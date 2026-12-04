"""Haber ve resmî metinlerden KESİNLEŞMİŞ rakamları çıkarır, kaynakları karşılaştırır.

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
    "olması halinde", "yalanla", "asılsız", "kesinleşmesine", "netleşmesi",
]
# Cümlede bunlardan biri yoksa kesinleşmiş sayılmaz.
CONFIRM_STEMS = [
    "oldu", "belirlendi", "açıklandı", "açıkladı", "kesinleşti", "yürürlüğe girdi",
    "ilan edildi", "yayımlandı", "yükseldi", "çıkarıldı", "liraya çıktı", "belli oldu",
    "gerçekleşti",
]
# Bir rakamın geçtiği yan cümlede bunlar varsa o rakam geçmişe aittir, alınmaz.
PAST_SUFFIXES = ["idi", "iken", "ydı", "ydi", "yken", "ydu", "ydü"]   # "liraydı", "iken"
PAST_WORDS = ["geçen yıl", "önceki", "eski", "dönemin", "bir önceki"]

MONTHS = {"ocak": 1, "şubat": 2, "mart": 3, "nisan": 4, "mayıs": 5, "haziran": 6, "temmuz": 7,
          "ağustos": 8, "eylül": 9, "ekim": 10, "kasım": 11, "aralık": 12}

YEAR_RE = re.compile(r"(?<!\d)(20\d{2})(?!\d)")
NUM_RE = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{4,7})(?:,(\d{1,2}))?\s*(?:tl\b|lira\w*|₺)"
)
BIN_RE = re.compile(
    r"(?<![\d.,])(\d{1,3})\s+bin(?:\s+(\d{1,3}))?\s+(?:tl\b|lira\w*)(?:\s+(\d{1,2})\s+kuruş)?"
)
PCT_RE = re.compile(r"(?:yüzde\s*|%\s*)(\d{1,3}(?:,\d{1,2})?)(?![\d.,]*\d)")


def tr_lower(s):
    return s.replace("I", "ı").replace("İ", "i").lower()


def split_sentences(text):
    text = re.sub(r"\s+", " ", text)
    parts = re.split(r"(?<=[.!?…])\s+(?=[\"“'A-ZÇĞİÖŞÜ0-9%])|\s+[|•]\s+", text)
    return [p.strip() for p in parts if p.strip()]


def split_clauses(sentence):
    # Sayı içindeki virgülden sonra boşluk olmaz ("34,88"), bu yüzden ", " güvenle bölünür
    return [c for c in re.split(r"[;:]\s+|,\s+|\s+-\s+|\s+ve\s+(?=\d)", sentence) if c.strip()]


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


def parse_percents(text_lower):
    """'yüzde 34,88' veya '%34,88' -> 0.3488"""
    return [round(float(m.group(1).replace(",", ".")) / 100, 6) for m in PCT_RE.finditer(text_lower)]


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


# ---------------- Kurallar ----------------

@dataclass
class Rule:
    """Hangi konudaki hangi rakamın hangi parametreye yazılacağı."""
    name: str
    section: str
    topic: list                     # cümlede geçmesi gereken ifadelerden biri
    params: dict                    # etiket -> parametre anahtarı
    kind: str = "amount_netgross"   # amount_netgross | amount | percent | percent_month
    require_any: list = field(default_factory=list)   # cümlede bunlardan biri de geçmeli
    clause_topic: list = field(default_factory=list)  # rakamın yan cümlesinde bunlardan biri geçmeli
    choose: object = None           # fonksiyon(cümle, yayın tarihi) -> etiket veya None
    reject_extra: list = field(default_factory=list)  # bu kurala özel ret ifadeleri
    min_value: float = 1000
    max_value: float = 10_000_000
    grows_yearly: bool = True       # önceki yıla göre azalamaz, en fazla 2,5 katına çıkabilir


def choose_retiree(s, pub_date):
    """Emekli zammı: SSK/Bağ-Kur mu memur mu, Ocak mı Temmuz mu?"""
    is_civil = "memur" in s
    is_ssk = any(k in s for k in ["ssk", "bağ-kur", "bağkur", "bağ kur", "4/a", "4/b"])
    if is_civil == is_ssk:       # ikisi birden ya da hiçbiri: belirsiz, alma
        return None
    if "temmuz" in s and "ocak" not in s:
        half = "jul"
    elif "ocak" in s and "temmuz" not in s:
        half = "jan"
    elif pub_date and pub_date.month in (12, 1, 2):
        half = "jan"
    elif pub_date and pub_date.month in (6, 7, 8):
        half = "jul"
    else:
        return None
    return ("civil_" if is_civil else "ssk_") + half


def choose_half(s, pub_date):
    """Yılda iki kez değişen tutar (ör. kıdem tazminatı tavanı): Ocak mı Temmuz dönemi mi?"""
    if "temmuz" in s and "ocak" not in s:
        return "jul"
    if "ocak" in s and "temmuz" not in s:
        return "jan"
    if pub_date and pub_date.month in (12, 1, 2):
        return "jan"
    if pub_date and pub_date.month in (6, 7, 8):
        return "jul"
    return None


RULES = [
    Rule(
        name="Asgari ücret", section="salary", topic=["asgari ücret"],
        params={"gross": "minimum_wage_gross_monthly", "net": "minimum_wage_net_monthly"},
    ),
    Rule(
        name="Kira artış oranı (TÜFE 12 aylık ortalama)", section="rent", kind="percent_month",
        topic=["kira artış", "kira zam", "12 aylık ortalama", "12 aylık enflasyon ortalama", "tavan zam"],
        require_any=["kira", "12 aylık"],
        clause_topic=["kira", "12 aylık", "ortalama", "tavan"],
        params={"value": "cpi_12m_average_change"}, min_value=0.0, max_value=2.0, grows_yearly=False,
    ),
    Rule(
        name="Emekli zammı", section="retiree", kind="percent", topic=["emekli"],
        require_any=["zam", "artış"], clause_topic=["zam", "artış"], choose=choose_retiree,
        # Ara dönem rakamları (ör. "5 aylık zam oranı") kesin zam değildir
        reject_extra=["1 aylık", "2 aylık", "3 aylık", "4 aylık", "5 aylık",
                      "bir aylık", "iki aylık", "üç aylık", "dört aylık", "beş aylık",
                      "şu ana kadar", "birikim", "kesinleşecek"],
        params={
            "ssk_jan": "ssk_bagkur_increase_rate_jan", "ssk_jul": "ssk_bagkur_increase_rate_jul",
            "civil_jan": "civil_servant_retiree_increase_rate_jan", "civil_jul": "civil_servant_retiree_increase_rate_jul",
        },
        min_value=0.0, max_value=1.5, grows_yearly=False,
    ),
    Rule(
        name="En düşük emekli aylığı", section="retiree", kind="amount",
        topic=["en düşük emekli aylığı", "en düşük emekli maaşı"],
        params={"value": "minimum_pension_monthly"}, min_value=5000, max_value=1_000_000,
    ),
    Rule(
        name="Bayram ikramiyesi", section="retiree", kind="amount", topic=["bayram ikramiyesi"],
        params={"value": "holiday_bonus_amount"}, min_value=500, max_value=200_000,
    ),
    Rule(
        name="Kıdem tazminatı tavanı", section="severance", kind="amount",
        topic=["kıdem tazminatı tavan"], choose=choose_half,
        params={"jan": "severance_ceiling_jan", "jul": "severance_ceiling_jul"},
        min_value=10_000, max_value=2_000_000,
    ),
    Rule(
        name="Tapu döner sermaye bedeli", section="property", kind="amount", topic=["döner sermaye"],
        require_any=["tapu"], params={"value": "revolving_fund_fee_amount"}, min_value=100, max_value=1_000_000,
    ),
]

# Resmî Gazete'de bu ifadeler geçerse "elle kontrol" bildirimi açılır (oranı nadiren değişen kalemler).
WATCH = [
    ("harçlar kanunu", "Tapu harcı oranı / döner sermaye"),
    ("harçlar genel tebliğ", "Tapu harcı oranı / döner sermaye"),
    ("taşınmaz ticareti", "Emlakçı hizmet bedeli sınırı"),
    ("katma değer vergisi kanunu", "KDV oranı"),
    ("geçici 67", "Mevduat faizi stopaj oranları"),
    ("vergi kesintisi oran", "Mevduat faizi stopaj oranları"),
    ("banka ve sigorta muameleleri vergisi", "Kredi BSMV oranı"),
    ("kaynak kullanımını destekleme fonu", "Kredi KKDF oranı"),
]


@dataclass
class Finding:
    param: str
    section: str
    value: object
    source: str
    url: str
    official: bool
    sentence: str
    subkey: str = None              # ör. "2026-11" (aylık TÜFE için)
    grows_yearly: bool = True


def _sentence_ok(s, rule):
    if "?" in s or not any(t in s for t in rule.topic):
        return False
    if rule.require_any and not any(t in s for t in rule.require_any):
        return False
    if any(r in s for r in REJECT_STEMS) or any(r in s for r in rule.reject_extra):
        return False
    return any(c in s for c in CONFIRM_STEMS)


def _clause_past(c):
    return any(re.search(re.escape(p) + r"\b", c) for p in PAST_SUFFIXES) or any(p in c for p in PAST_WORDS)


def _add_month(y, m, k):
    total = y * 12 + (m - 1) + k
    return total // 12, total % 12 + 1


def latest_cpi_month(pub_date):
    """Bir tarihte açıklanmış en son TÜFE ayı. TÜİK her ayın 3'ünde bir önceki ayı açıklar."""
    return _add_month(pub_date.year, pub_date.month, -1 if pub_date.day >= 3 else -2)


def _month_year(s, pub_date):
    """Haberin hangi TÜFE ayına ait olduğu.

    Veri ayı yayın tarihinden bulunur (ör. 3 Aralık'ta açıklanan = Kasım). Cümlede ay adı varsa
    ya veri ayı ("Kasım ayı kira artış oranı") ya da uygulama ayı ("Aralık'ta kiracılara") olmalı;
    başka bir ay geçiyorsa cümle alınmaz.
    """
    if pub_date is None:
        return None
    data_y, data_m = latest_cpi_month(pub_date)
    apply_y, apply_m = _add_month(data_y, data_m, 1)
    months = {n for name, n in MONTHS.items() if re.search(r"\b" + name, s)}
    if months - {data_m, apply_m}:
        return None
    years = {int(y) for y in YEAR_RE.findall(s)}
    if years - {data_y, apply_y}:
        return None
    return data_y, data_m


def extract(text, rule, target_year, context_year=None, pub_date=None):
    """Metinden (etiket, değer, cümle, alt_anahtar) listesi çıkarır.

    context_year: haberin yayın tarihine göre hangi yıla ait olduğu. Cümlede
    yıl yazmıyorsa yalnızca context_year == target_year ise kabul edilir.
    """
    out = []
    for sentence in split_sentences(text):
        s = tr_lower(sentence)
        if not _sentence_ok(s, rule):
            continue
        subkey = None
        if rule.kind == "percent_month":
            my = _month_year(s, pub_date)
            if not my or my[0] != target_year:
                continue
            subkey = f"{my[0]}-{my[1]:02d}"
        else:
            years = {int(y) for y in YEAR_RE.findall(s)}
            if years:
                if target_year not in years:
                    continue
            elif context_year != target_year:
                continue

        label_fixed = None
        if rule.choose:
            label_fixed = rule.choose(s, pub_date)
            if label_fixed is None:
                continue
        elif rule.kind != "amount_netgross":
            label_fixed = "value"

        for clause in split_clauses(sentence):
            c = tr_lower(clause)
            if rule.kind != "percent_month" and ({int(y) for y in YEAR_RE.findall(c)} - {target_year}):
                continue
            if _clause_past(c):
                continue
            if rule.clause_topic and not any(t in c for t in rule.clause_topic):
                continue
            if rule.kind in ("percent", "percent_month"):
                for value in parse_percents(c):
                    if rule.min_value <= value <= rule.max_value:
                        out.append((label_fixed, value, sentence.strip(), subkey))
                continue
            for value, a, b in parse_amounts(c):
                if not (rule.min_value <= value <= rule.max_value):
                    continue
                label = label_fixed or detect_kind(c, a, b)
                if label and label in rule.params:
                    out.append((label, round(value, 2), sentence.strip(), subkey))
    return out


def watch_hits(text):
    t = tr_lower(text)
    return sorted({topic for key, topic in WATCH if key in t})


# ---------------- Gelir vergisi tarifesi ----------------

def cumulative_tax(income, brackets):
    tax, lower = 0.0, 0.0
    for up, rate in brackets:
        upper = float("inf") if up is None else up
        if income <= lower:
            break
        tax += (min(income, upper) - lower) * rate
        lower = upper
    return tax


_N = r"(\d{1,3}(?:\.\d{3})+|\d+)"
_FIRST_RE = re.compile(_N + r" tl'?ye kadar %\s?(\d{1,2})")
_PART = _N + r" tl'?(nin|den fazlasının) " + _N + r" tl'?si için " + _N + r" tl"
_SEG_RE = re.compile(_PART + r"(?: \(ücret gelirlerinde " + _PART + r"\))?,? fazlası %\s?(\d{1,2})")


def _num(s):
    return int(s.replace(".", ""))


def parse_brackets(text):
    """Resmî tarife metninden ücret gelirleri dilimlerini çıkarır.

    Biçim: "X TL'ye kadar %15, Y TL'nin X TL'si için A TL (ücret gelirlerinde ...), fazlası %20, ..."
    Metnin kendi içindeki "... için A TL" tutarları yeniden hesaplanarak doğrulanır;
    tek bir rakam tutmazsa hiçbir şey döndürülmez.
    """
    t = tr_lower(text).replace("’", "'").replace("‘", "'")
    t = re.sub(r"\s+", " ", t)
    first = _FIRST_RE.search(t)
    if not first:
        return None
    up1, rate1 = _num(first.group(1)), int(first.group(2)) / 100
    general, wage = [(up1, rate1)], [(up1, rate1)]
    pos = first.end()
    while True:
        m = _SEG_RE.search(t, pos)
        if not m or m.start() - pos > 40:
            break
        g_upper, g_form, g_lower, g_tax = m.group(1), m.group(2), m.group(3), m.group(4)
        rate = int(m.group(9)) / 100
        w_upper, w_form, w_lower, w_tax = (m.group(5), m.group(6), m.group(7), m.group(8)) if m.group(5) else (g_upper, g_form, g_lower, g_tax)
        for lst, upper, form, lower, tax in ((general, g_upper, g_form, g_lower, g_tax), (wage, w_upper, w_form, w_lower, w_tax)):
            lower_v = _num(lower)
            if lst[-1][0] != lower_v:
                return None   # alt sınır önceki dilimin üst sınırı olmalı
            if abs(cumulative_tax(lower_v, lst) - _num(tax)) > 1:
                return None   # metindeki vergi tutarı tutmuyor -> yanlış okuma
            lst.append((None if form == "den fazlasının" else _num(upper), rate))
        pos = m.end()
        if general[-1][0] is None:
            break
    if len(wage) < 3 or wage[-1][0] is not None:
        return None
    rates = [r for _, r in wage]
    if rates != sorted(rates):
        return None
    return tuple(wage)


def tariff_year(text):
    """Tarife metninin hangi yıl için olduğu ("2027 yılında elde edilen gelirler...")."""
    m = re.search(r"(20\d{2}) (?:takvim )?yılı(?:nda)?\s+(?:elde edilen )?gelir", tr_lower(text))
    return int(m.group(1)) if m else None


# ---------------- Karar ----------------

@dataclass
class Decision:
    param: str
    section: str
    value: object = None
    status: str = None              # "verified" (resmî kaynak) | "announced" (yalnız haber)
    sources: list = field(default_factory=list)
    conflict: bool = False
    reason: str = ""
    subkey: str = None
    grows_yearly: bool = True


def outlet(f):
    return f.source


def fmt(v):
    if isinstance(v, float) and v < 5:
        return f"%{v * 100:.2f}".replace(".", ",")
    if isinstance(v, (int, float)):
        return f"{v:,.2f}"
    return str(v)


def decide(findings, min_news_outlets=3):
    """Aynı parametre (ve aynı ay) için bulunan değerleri karşılaştırır."""
    by_param = {}
    for f in findings:
        by_param.setdefault((f.section, f.param, f.subkey), []).append(f)

    decisions = []
    for (section, param, subkey), fs in by_param.items():
        groups = {}
        for f in fs:
            groups.setdefault(f.value, []).append(f)
        ranked = sorted(groups.items(), key=lambda kv: -len({outlet(x) for x in kv[1]}))
        top_value, top = ranked[0]
        top_outlets = {outlet(x) for x in top}
        official_outlets = {outlet(x) for x in top if x.official}
        d = Decision(param=param, section=section, subkey=subkey, grows_yearly=fs[0].grows_yearly)

        others = [(v, {outlet(x) for x in g}) for v, g in ranked[1:]]
        official_conflict = any(x.official for v, g in ranked[1:] for x in g)
        strong_other = any(len(o) >= 2 for _, o in others)
        weak_other = any(len(o) == 1 for _, o in others)
        if official_conflict or strong_other or (weak_other and len(top_outlets) < 3):
            d.conflict = True
            d.reason = "Kaynaklar farklı rakamlar söylüyor: " + ", ".join(
                f"{fmt(v)} ({len({outlet(x) for x in g})} kaynak)" for v, g in ranked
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
