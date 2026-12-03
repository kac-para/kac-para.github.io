"""Güncel rakamları kaynaklardan okur ve data/parameters.json'ı günceller.

Kullanım:
  python tools/update_data.py           -> sadece gösterir, dosyaya yazmaz (deneme)
  python tools/update_data.py --write   -> kurallar sağlanırsa dosyaya yazar

Çıkış kodu: 0 = sorun yok, 2 = kaynaklar çelişiyor (insan bakmalı)
Hiçbir ek paket gerektirmez.
"""
import datetime
import email.utils
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract import RULES, Decision, Finding, decide, extract  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PARAMS = ROOT / "data" / "parameters.json"
SOURCES = ROOT / "data" / "sources.json"
LOG = ROOT / "data" / "update-log.json"
UA = "Mozilla/5.0 (compatible; rate-checker/1.0)"
MAX_BYTES = 3_000_000
# Asgari ücret gibi tutarlar bir önceki yıla göre en fazla bu kat artabilir, azalamaz.
MAX_YEARLY_GROWTH = 2.5


# ---------------- Okuma ----------------

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read(MAX_BYTES).decode("utf-8", "replace")


def strip_html(s):
    s = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", s or "")
    s = re.sub(r"(?s)<br\s*/?>|</(p|div|li|h\d|tr|a|span)>", ". ", s)
    s = re.sub(r"(?s)<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def parse_date(text):
    if not text:
        return None
    try:
        return email.utils.parsedate_to_datetime(text).date()
    except (TypeError, ValueError):
        pass
    try:
        return datetime.date.fromisoformat(text.strip()[:10])
    except ValueError:
        return None


def parse_feed(xml_text):
    """RSS ve Atom akışlarından (başlık+özet, bağlantı, tarih) listesi."""
    root = ET.fromstring(xml_text.lstrip("﻿").strip())
    items = []
    for it in root.iter("item"):
        title = it.findtext("title") or ""
        desc = it.findtext("description") or ""
        items.append((strip_html(title) + ". " + strip_html(desc), it.findtext("link") or "", parse_date(it.findtext("pubDate"))))
    ns = "{http://www.w3.org/2005/Atom}"
    for e in root.iter(ns + "entry"):
        title = e.findtext(ns + "title") or ""
        summ = e.findtext(ns + "summary") or e.findtext(ns + "content") or ""
        link_el = e.find(ns + "link")
        link = link_el.get("href") if link_el is not None else ""
        date = parse_date(e.findtext(ns + "published") or e.findtext(ns + "updated"))
        items.append((strip_html(title) + ". " + strip_html(summ), link, date))
    return items


def context_year(date):
    """Yıl yazmayan bir haberin hangi yıla ait sayılacağı (Aralık haberleri = gelecek yıl)."""
    if date is None:
        return None
    return date.year + 1 if date.month == 12 else date.year


def collect(sources, target_years, today, fetcher=fetch):
    findings, status = [], []
    for src in sources:
        outlet = src.get("group", src["name"])
        try:
            body = fetcher(src["url"])
            if src["type"] == "feed":
                items = parse_feed(body)
            else:
                items = [(strip_html(body), src["url"], today)]
            status.append({"source": src["name"], "ok": True, "items": len(items)})
        except Exception as e:  # bir kaynak çökerse diğerleri devam eder
            status.append({"source": src["name"], "ok": False, "error": f"{type(e).__name__}: {e}"[:200]})
            continue
        for text, link, date in items:
            if date and (today - date).days > 120:
                continue  # eski haber
            for rule in RULES:
                for year in target_years:
                    for kind, value, sentence in extract(text, rule, year, context_year(date)):
                        findings.append((year, Finding(
                            param=rule.params[kind], section=rule.section, value=value,
                            source=outlet, url=link or src["url"], official=src["official"], sentence=sentence[:300],
                        )))
    return findings, status


# ---------------- Karar ve yazma ----------------

def employee_rates(section):
    s, u = section.get("sgk_employee_rate", {}).get("value"), section.get("unemployment_employee_rate", {}).get("value")
    return (s, u) if s is not None and u is not None else None


def apply_decisions(data, year, decisions, today, report):
    """Kararları kontrol edip uygular. Değişiklik olduysa True döner."""
    changed = False
    years = data["years"]
    by_param = {d.param: d for d in decisions if not d.conflict and d.value is not None}

    for d in decisions:
        if d.conflict:
            report["conflicts"].append({"year": year, "param": d.param, "reason": d.reason})
        elif d.value is None:
            report["skipped"].append({"year": year, "param": d.param, "reason": d.reason})

    # Asgari ücret: net ve brüt birbirini tutmalı (oranlar biliniyorsa)
    sal = years[year].get("salary", {})
    g, n = by_param.get("minimum_wage_gross_monthly"), by_param.get("minimum_wage_net_monthly")
    rates = employee_rates(sal)
    if rates and g and n:
        expected_net = round(g.value - round(g.value * rates[0], 2) - round(g.value * rates[1], 2), 2)
        if abs(expected_net - n.value) > 0.01:
            report["conflicts"].append({"year": year, "param": "minimum_wage", "reason":
                f"Brüt {g.value} için hesaplanan net {expected_net}, haberlerdeki net {n.value} ile tutmuyor."})
            return False
    if rates and n and not g:
        # Yalnızca net açıklandıysa brütü türet ve ileri hesapla doğrula
        gross = round(n.value / (1 - rates[0] - rates[1]), 2)
        for cand in (gross - 0.01, gross, gross + 0.01):
            cand = round(cand, 2)
            if round(cand - round(cand * rates[0], 2) - round(cand * rates[1], 2), 2) == n.value:
                by_param["minimum_wage_gross_monthly"] = Decision(
                    param="minimum_wage_gross_monthly", section="salary", value=cand, status=n.status,
                    sources=n.sources, reason="Açıklanan netten hesaplandı: " + n.reason)
                break

    for param, d in by_param.items():
        entry = years[year][d.section].get(param)
        if entry is None:
            report["skipped"].append({"year": year, "param": param, "reason": "Parametre dosyada tanımlı değil."})
            continue
        prev_year = str(int(year) - 1)
        prev = years.get(prev_year, {}).get(d.section, {}).get(param, {}).get("value")
        if isinstance(prev, (int, float)) and not (prev <= d.value <= prev * MAX_YEARLY_GROWTH):
            report["conflicts"].append({"year": year, "param": param, "reason":
                f"Mantık dışı değişim: {prev_year} = {prev}, bulunan = {d.value}."})
            continue
        if entry.get("status") == "verified" and entry.get("value") not in (None, d.value):
            report["conflicts"].append({"year": year, "param": param, "reason":
                f"Doğrulanmış değer {entry['value']}, kaynaklar {d.value} diyor."})
            continue
        if entry.get("status") == "verified" and d.status == "announced":
            entry["last_checked"] = today.isoformat()
            continue  # resmî değer haberle düşürülmez
        if entry.get("value") == d.value and entry.get("status") == d.status:
            entry["last_checked"] = today.isoformat()
            continue
        official = [s for s in d.sources if s["official"]]
        entry.update({
            "value": d.value,
            "source_url": (official or d.sources)[0]["url"],
            "effective_date": entry.get("effective_date") or f"{year}-01-01",
            "last_checked": today.isoformat(),
            "status": d.status,
            "sources": [{"name": s["name"], "url": s["url"]} for s in d.sources],
            "auto_updated": today.isoformat(),
        })
        report["updated"].append({"year": year, "param": param, "value": d.value, "status": d.status, "reason": d.reason})
        changed = True
    return changed


def run(write=False, today=None, fetcher=fetch):
    today = today or datetime.date.today()
    data = json.loads(PARAMS.read_text(encoding="utf-8"))
    sources = json.loads(SOURCES.read_text(encoding="utf-8"))["sources"]
    target_years = [y for y in (today.year, today.year + 1) if str(y) in data["years"]]

    findings, status = collect(sources, target_years, today, fetcher)
    report = {"run_at": datetime.datetime.now().isoformat(timespec="seconds"), "sources": status,
              "findings": len(findings), "updated": [], "conflicts": [], "skipped": []}
    changed = False
    for year in target_years:
        decisions = decide([f for y, f in findings if y == year])
        changed |= apply_decisions(data, str(year), decisions, today, report)

    if write:
        if changed:
            PARAMS.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        LOG.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report, changed


def print_report(report, changed, write):
    ok = [s for s in report["sources"] if s["ok"]]
    print(f"Kaynaklar: {len(ok)}/{len(report['sources'])} okundu. Kesinleşmiş ifade bulunan cümle: {report['findings']}")
    for s in report["sources"]:
        if not s["ok"]:
            print(f"  ! {s['source']} okunamadı: {s['error']}")
    for u in report["updated"]:
        print(f"  GÜNCELLENDİ {u['year']} {u['param']} = {u['value']} ({u['status']}) - {u['reason']}")
    for c in report["conflicts"]:
        print(f"  ÇELİŞKİ {c['year']} {c['param']}: {c['reason']}")
    for s in report["skipped"]:
        print(f"  bekleniyor {s['year']} {s['param']}: {s['reason']}")
    if not (report["updated"] or report["conflicts"] or report["skipped"]):
        print("  Yeni açıklanmış bir rakam yok; hiçbir şey değişmedi.")
    if not write:
        print("(Deneme modu: dosyaya bir şey yazılmadı. Yazmak için --write ekleyin.)")
    elif changed:
        print("parameters.json güncellendi.")


if __name__ == "__main__":
    write = "--write" in sys.argv
    report, changed = run(write=write)
    print_report(report, changed, write)
    sys.exit(2 if report["conflicts"] else 0)
