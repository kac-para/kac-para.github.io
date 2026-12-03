"""Haber ve resmî metinlerden KESİNLEŞMİŞ tutarları çıkarır, kaynakları karşılaştırır.

Temel kurallar:
- "beklenen", "talep", "tahmin" gibi ifadeler geçen cümleler ASLA kullanılmaz.
- Cümlede "oldu / belirlendi / açıklandı" gibi kesinleşme ifadesi olmalı.
- Bir değer ancak resmî kaynak ya da en az 3 farklı haber kuruluşu aynı rakamı
  söylediğinde kabul edilir; kaynaklar çelişirse hiçbir şey değişmez.
"""
import re
from dataclasses import dataclass, field

# Bu kökler geçen cümle tamamen atılır (küçük harfle aranır).
REJECT_STEMS = [
    "beklen", "talep", "tahmin", "kulis", "iddia", "teklif", "olabilir", "senaryo",
    "masada", "öner", "anket", "isted", "istiyor", "gündem", "konuşul", "ihtimal",
    "muhtemel", "simülasyon", "olacak mı", "ne kadar olacak", "kaç tl olacak", "kaç lira olacak",
    "pazarlık", "müzakere", "hedefl", "öngör", "planlan", "değerlendiril",
    "tartışıl", "sinyal", "ipucu", "uzman", "hesaplan", "olursa", "olması hâlinde",
    "olması halinde", "yalanla", "asılsız",
]
# Cümlede bunlardan biri yoksa kesinleşmiş sayılmaz.
CONFIRM_STEMS = [
    "oldu", "belirlendi", "açıklandı", "açıkladı", "kesinleşti", "yürürlüğe girdi",
    "ilan edildi", "yayımlandı", "yükseldi", "çıkarıldı", "liraya çıktı", "belli oldu",
]
# Bir tutarın geçtiği yan cümlede bunlar varsa o tutar geçmişe aittir, alınmaz.
PAST_SUFFIXES = ["idi", "iken", "ydı", "ydi", "yken", "ydu", "ydü"]   # "liraydı", "iken"
PAST_WORDS = ["geçen yıl", "önceki", "eski", "dönemin", "bir önceki"]

YEAR_RE = re.compile(r"(?<!\d)(20\d{2})(?!\d)")
NUM_RE = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{4,7})(?:,(\d{1,2}))?\s*(?:tl\b|lira\w*|₺)"
)
BIN_RE = re.compile(
    r"(?<![\d.,])(\d{1,3})\s+bin(?:\s+(\d{1,3}))?\s+(?:tl\b|lira\w*)(?:\s+(\d{1,2})\s+kuruş)?"
)


def tr_lower(s):
    return s.replace("I", "ı").replace("İ", "i").lower()


def split_sentences(text):
    text = re.sub(r"\s+", " ", text)
    parts = re.split(r"(?<=[.!?…])\s+(?=[\"“'A-ZÇĞİÖŞÜ0-9])|\s+[|•]\s+", text)
    return [p.strip() for p in parts if p.strip()]


def split_clauses(sentence):
    return [c for c in re.split(r"[;:]\s+|,\s+(?=\D)|\s+-\s+|\s+ve\s+(?=\d)", sentence) if c.strip()]


def parse_amounts(text_lower):
    """Metindeki TL tutarlarını (değer, başlangıç, bitiş) olarak döner."""
    found = []
    for m in NUM_RE.finditer(text_lower):
        whole = int(m.group(1).replace(".", ""))
        kurus = int((m.group(2) or "0").ljust(2, "0"))
        found.append((whole + kurus / 100, m.start(), m.end()))
    for m in BIN_RE.finditer(text_lower):
        whole = int(m.group(1)) * 1000 + int(m.group(2) or 0)
        kurus = int(m.group(3) or 0)
        found.append((whole + kurus / 100, m.start(), m.end()))
    return found


def detect_kind(clause_lower, start, end):
    """Tutarın net mi brüt mü olduğunu, hemen önündeki/arkasındaki kelimeden bulur."""
    before = clause_lower[max(0, start - 45):start]
    after = clause_lower[end:end + 25]

    def last(pattern, s):
        ms = list(re.finditer(pattern, s))
        return ms[-1].start() if ms else -1

    n, b = last(r"\bnet(?:i|te)?\b", before), last(r"\bbrüt\w*", before)
    if n >= 0 or b >= 0:
        return "net" if n > b else "gross"
    if re.search(r"^\W*(?:olarak\s+)?net\b", after):
        return "net"
    if re.search(r"^\W*(?:olarak\s+)?brüt\b", after):
        return "gross"
    has_net = re.search(r"\bnet(?:i|te)?\b", clause_lower) is not None
    has_gross = re.search(r"\bbrüt\w*", clause_lower) is not None
    if has_net != has_gross:
        return "net" if has_net else "gross"
    return None


@dataclass
class Rule:
    """Hangi konunun hangi parametreye yazılacağı."""
    section: str
    topic: list                     # cümlede geçmesi gereken ifadelerden biri
    params: dict                    # {"net": "anahtar", "gross": "anahtar"}
    min_value: float = 1000
    max_value: float = 10_000_000


RULES = [
    Rule(
        section="salary",
        topic=["asgari ücret"],
        params={"gross": "minimum_wage_gross_monthly", "net": "minimum_wage_net_monthly"},
    ),
]


@dataclass
class Finding:
    param: str
    section: str
    value: float
    source: str
    url: str
    official: bool
    sentence: str


def extract(text, rule, target_year, context_year=None):
    """Metinden (tür, değer, cümle) listesi çıkarır.

    context_year: haberin yayın tarihine göre hangi yıla ait olduğu. Cümlede
    yıl yazmıyorsa yalnızca context_year == target_year ise kabul edilir.
    """
    out = []
    for sentence in split_sentences(text):
        s = tr_lower(sentence)
        if "?" in s or not any(t in s for t in rule.topic):
            continue
        if any(r in s for r in REJECT_STEMS):
            continue
        if not any(c in s for c in CONFIRM_STEMS):
            continue
        years = {int(y) for y in YEAR_RE.findall(s)}
        if years:
            if target_year not in years:
                continue
        elif context_year != target_year:
            continue
        for clause in split_clauses(sentence):
            c = tr_lower(clause)
            clause_years = {int(y) for y in YEAR_RE.findall(c)}
            if clause_years - {target_year}:
                continue
            if any(re.search(re.escape(p) + r"\b", c) for p in PAST_SUFFIXES):
                continue
            if any(p in c for p in PAST_WORDS):
                continue
            for value, a, b in parse_amounts(c):
                if not (rule.min_value <= value <= rule.max_value):
                    continue
                kind = detect_kind(c, a, b)
                if kind and kind in rule.params:
                    out.append((kind, round(value, 2), sentence.strip()))
    return out


@dataclass
class Decision:
    param: str
    section: str
    value: float = None
    status: str = None              # "verified" (resmî kaynak) | "announced" (yalnız haber)
    sources: list = field(default_factory=list)
    conflict: bool = False
    reason: str = ""


def outlet(f):
    return f.source


def decide(findings, min_news_outlets=3):
    """Aynı parametre için bulunan değerleri karşılaştırır."""
    by_param = {}
    for f in findings:
        by_param.setdefault((f.section, f.param), []).append(f)

    decisions = []
    for (section, param), fs in by_param.items():
        groups = {}
        for f in fs:
            groups.setdefault(f.value, []).append(f)
        ranked = sorted(groups.items(), key=lambda kv: -len({outlet(x) for x in kv[1]}))
        top_value, top = ranked[0]
        top_outlets = {outlet(x) for x in top}
        official_outlets = {outlet(x) for x in top if x.official}
        d = Decision(param=param, section=section)

        others = [(v, {outlet(x) for x in g}) for v, g in ranked[1:]]
        official_conflict = any(x.official for v, g in ranked[1:] for x in g)
        strong_other = any(len(o) >= 2 for _, o in others)
        weak_other = any(len(o) == 1 for _, o in others)
        if official_conflict or strong_other or (weak_other and len(top_outlets) < 3):
            d.conflict = True
            d.reason = "Kaynaklar farklı rakamlar söylüyor: " + ", ".join(
                f"{v:,.2f} ({len({outlet(x) for x in g})} kaynak)" for v, g in ranked
            )
            decisions.append(d)
            continue

        unique_sources = []
        seen = set()
        for x in sorted(top, key=lambda x: not x.official):
            if x.source not in seen:
                seen.add(x.source)
                unique_sources.append({"name": x.source, "url": x.url, "official": x.official, "sentence": x.sentence})

        if official_outlets:
            d.value, d.status, d.sources = top_value, "verified", unique_sources
            d.reason = f"Resmî kaynak: {', '.join(sorted(official_outlets))}"
        elif len(top_outlets) >= min_news_outlets:
            d.value, d.status, d.sources = top_value, "announced", unique_sources
            d.reason = f"{len(top_outlets)} haber kuruluşu aynı rakamı veriyor; resmî yayın bekleniyor."
        else:
            d.reason = f"Yeterli kaynak yok ({len(top_outlets)} kaynak, en az {min_news_outlets} gerekli)."
        decisions.append(d)
    return decisions
