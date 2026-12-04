"""Güncel rakamları kaynaklardan okur ve data/parameters.json'ı günceller.

Kullanım:
  python tools/update_data.py           -> sadece gösterir, dosyaya yazmaz (deneme)
  python tools/update_data.py --write   -> kurallar sağlanırsa dosyaya yazar

Çıkış kodu: 0 = sorun yok, 2 = insan bakmalı (kaynaklar çelişiyor veya Resmî Gazete'de ilgili düzenleme var)
Hiçbir ek paket gerektirmez.
"""
import datetime
import email.utils
import html
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract import (RULES, Decision, Finding, decide, extract, fmt, parse_brackets,  # noqa: E402
                     tariff_year, tr_lower, watch_hits)
from fuel import PARAMS as FUEL_PARAMS, collect_fuel, decide_fuel  # noqa: E402
import evds  # noqa: E402
import cpi_table  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PARAMS = ROOT / "data" / "parameters.json"
SOURCES = ROOT / "data" / "sources.json"
LOG = ROOT / "data" / "update-log.json"
INFLATION = ROOT / "data" / "inflation.json"
UA = "Mozilla/5.0 (compatible; rate-checker/1.0)"
MAX_BYTES = 3_000_000
MAX_YEARLY_GROWTH = 2.5
MAX_FOLLOW = 6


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


def follow_links(body, base_url, keywords):
    """Resmî sayfadaki, başlığında anahtar kelime geçen bağlantılar (aynı site)."""
    host = urllib.parse.urlparse(base_url).netloc
    out = []
    for href, text in re.findall(r'(?is)<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', body):
        label = tr_lower(strip_html(text))
        if not any(k in label for k in keywords):
            continue
        url = urllib.parse.urljoin(base_url, html.unescape(href))
        if urllib.parse.urlparse(url).netloc == host and url not in out:
            out.append(url)
    return out[:MAX_FOLLOW]


def context_year(date):
    """Yıl yazmayan bir haberin hangi yıla ait sayılacağı (Aralık haberleri = gelecek yıl)."""
    if date is None:
        return None
    return date.year + 1 if date.month == 12 else date.year


def _findings_from_text(text, link, date, src, outlet, target_years):
    found = []
    for rule in RULES:
        for year in target_years:
            for label, value, sentence, subkey in extract(text, rule, year, context_year(date), date):
                found.append((year, Finding(
                    param=rule.params[label], section=rule.section, value=value, source=outlet,
                    url=link or src["url"], official=src["official"], sentence=sentence[:300],
                    subkey=subkey, grows_yearly=rule.grows_yearly,
                )))
    # Gelir vergisi tarifesi yalnızca resmî metinden okunur (metin kendi içinde doğrulanır)
    if src["official"]:
        brackets = parse_brackets(text)
        year = tariff_year(text) or context_year(date)
        if brackets and year in target_years:
            found.append((year, Finding(
                param="income_tax_brackets_wage", section="salary", value=brackets, source=outlet,
                url=link or src["url"], official=True, sentence="Gelir vergisi tarifesi (ücret gelirleri)",
            )))
    return found


def collect(sources, target_years, today, fetcher=fetch):
    findings, status, watch = [], [], []
    for src in sources:
        outlet = src.get("group", src["name"])
        try:
            body = fetcher(src["url"])
            if src["type"] == "feed":
                items = parse_feed(body)
            else:
                items = [(strip_html(body), src["url"], today)]
                for url in follow_links(body, src["url"], src.get("follow", [])):
                    try:
                        items.append((strip_html(fetcher(url)), url, today))
                    except Exception:
                        pass
            status.append({"source": src["name"], "ok": True, "items": len(items)})
        except Exception as e:  # bir kaynak çökerse diğerleri devam eder
            status.append({"source": src["name"], "ok": False, "error": f"{type(e).__name__}: {e}"[:200]})
            continue
        for text, link, date in items:
            if date and (today - date).days > 120:
                continue  # eski haber
            findings += _findings_from_text(text, link, date, src, outlet, target_years)
            if src["official"] and src.get("watch"):
                for topic in watch_hits(text):
                    watch.append({"source": src["name"], "url": link, "topic": topic})
    return findings, status, watch


def collect_evds(target_years, api_key=None, index_fetcher=None):
    """TCMB endeksinden hesaplanan resmî değerler (anahtar yoksa boş)."""
    api_key = api_key if api_key is not None else evds.key()
    if not api_key:
        return [], [{"source": evds.SOURCE_NAME, "ok": True, "items": 0, "note": "Anahtar yok, atlandı"}]
    try:
        index = (index_fetcher or evds.fetch_index)(min(target_years) - 2, max(target_years), api_key)
    except Exception as e:
        return [], [{"source": evds.SOURCE_NAME, "ok": False, "error": f"{type(e).__name__}: {e}"[:200]}]
    found = []
    for year, section, param, value, subkey in evds.computed_values(index, target_years):
        found.append((year, Finding(param=param, section=section, value=value, source=evds.SOURCE_NAME,
                                    url=evds.SOURCE_URL, official=True, sentence="TCMB TÜFE endeksinden kanuni formülle hesaplandı",
                                    subkey=subkey, grows_yearly=False)))
    return found, [{"source": evds.SOURCE_NAME, "ok": True, "items": len(index)}]


# ---------------- Karar ve yazma ----------------

def usable(entry):
    return entry is not None and entry.get("value") is not None and entry.get("status") in ("verified", "announced")


def employee_rates(section):
    s, u = section.get("sgk_employee_rate", {}), section.get("unemployment_employee_rate", {})
    return (s["value"], u["value"]) if usable(s) and usable(u) else None


def _as_json(v):
    if isinstance(v, tuple):  # gelir vergisi dilimleri
        return [{"up_to": up, "rate": rate} for up, rate in v]
    return v


def apply_decisions(data, year, decisions, today, report):
    """Kararları kontrol edip uygular. Değişiklik olduysa True döner."""
    changed = False
    years = data["years"]
    by_param = {(d.param, d.subkey): d for d in decisions if not d.conflict and d.value is not None}

    for d in decisions:
        label = d.param + (f" [{d.subkey}]" if d.subkey else "")
        if d.conflict:
            report["conflicts"].append({"year": year, "param": label, "reason": d.reason})
        elif d.value is None:
            report["skipped"].append({"year": year, "param": label, "reason": d.reason})

    # Asgari ücret: net ve brüt birbirini tutmalı (oranlar biliniyorsa)
    sal = years[year].get("salary", {})
    g, n = by_param.get(("minimum_wage_gross_monthly", None)), by_param.get(("minimum_wage_net_monthly", None))
    rates = employee_rates(sal)
    if rates and g and n:
        expected_net = round(g.value - round(g.value * rates[0], 2) - round(g.value * rates[1], 2), 2)
        if abs(expected_net - n.value) > 0.01:
            report["conflicts"].append({"year": year, "param": "minimum_wage", "reason":
                f"Brüt {g.value} için hesaplanan net {expected_net}, haberlerdeki net {n.value} ile tutmuyor."})
            by_param.pop(("minimum_wage_gross_monthly", None))
            by_param.pop(("minimum_wage_net_monthly", None))
    if rates and n and not g:
        # Yalnızca net açıklandıysa brütü türet ve ileri hesapla doğrula
        gross = round(n.value / (1 - rates[0] - rates[1]), 2)
        for cand in (gross - 0.01, gross, gross + 0.01):
            cand = round(cand, 2)
            if round(cand - round(cand * rates[0], 2) - round(cand * rates[1], 2), 2) == n.value:
                by_param[("minimum_wage_gross_monthly", None)] = Decision(
                    param="minimum_wage_gross_monthly", section="salary", value=cand, status=n.status,
                    sources=n.sources, reason="Açıklanan netten hesaplandı: " + n.reason)
                break

    for (param, subkey), d in by_param.items():
        entry = years[year].get(d.section, {}).get(param)
        label = param + (f" [{subkey}]" if subkey else "")
        if entry is None:
            report["skipped"].append({"year": year, "param": label, "reason": "Parametre dosyada tanımlı değil."})
            continue
        if subkey:
            changed |= _apply_month(entry, d, today, report, year, label)
            continue
        prev_year = str(int(year) - 1)
        prev = years.get(prev_year, {}).get(d.section, {}).get(param, {}).get("value")
        if d.grows_yearly and isinstance(prev, (int, float)) and not (prev <= d.value <= prev * MAX_YEARLY_GROWTH):
            report["conflicts"].append({"year": year, "param": label, "reason":
                f"Mantık dışı değişim: {prev_year} = {prev}, bulunan = {fmt(d.value)}."})
            continue
        new_value = _as_json(d.value)
        if entry.get("status") == "verified" and entry.get("value") not in (None, new_value):
            report["conflicts"].append({"year": year, "param": label, "reason":
                f"Doğrulanmış değer {fmt(entry['value'])}, kaynaklar {fmt(d.value)} diyor."})
            continue
        if entry.get("status") == "verified" and d.status == "announced":
            entry["last_checked"] = today.isoformat()
            continue  # resmî değer haberle düşürülmez
        if entry.get("value") == new_value and entry.get("status") == d.status:
            entry["last_checked"] = today.isoformat()
            continue
        official = [s for s in d.sources if s["official"]]
        entry.update({
            "value": new_value,
            "source_url": (official or d.sources)[0]["url"],
            "effective_date": entry.get("effective_date") or f"{year}-01-01",
            "last_checked": today.isoformat(),
            "status": d.status,
            "sources": [{"name": s["name"], "url": s["url"]} for s in d.sources],
            "auto_updated": today.isoformat(),
        })
        report["updated"].append({"year": year, "param": label, "value": fmt(d.value), "status": d.status, "reason": d.reason})
        changed = True
    return changed


def _apply_month(entry, d, today, report, year, label):
    """Aylık tablo (TÜFE) için tek bir ayı günceller."""
    months = entry.setdefault("months", {})
    meta = months.get(d.subkey, {})
    current = (entry.get("value") or {}).get(d.subkey)
    if meta.get("status") == "verified" and current not in (None, d.value):
        report["conflicts"].append({"year": year, "param": label, "reason":
            f"Doğrulanmış değer {fmt(current)}, kaynaklar {fmt(d.value)} diyor."})
        return False
    if meta.get("status") == "verified" and d.status == "announced":
        return False
    if current == d.value and meta.get("status") == d.status:
        meta["last_checked"] = today.isoformat()
        return False
    entry.setdefault("value", {})[d.subkey] = d.value
    official = [s for s in d.sources if s["official"]]
    months[d.subkey] = {"status": d.status, "last_checked": today.isoformat(),
                        "sources": [{"name": s["name"], "url": s["url"]} for s in d.sources]}
    # Tablonun genel durumu: içindeki en zayıf dolu ay
    statuses = [m["status"] for m in months.values()]
    entry["status"] = "verified" if all(s == "verified" for s in statuses) else "announced"
    entry["source_url"] = (official or d.sources)[0]["url"]
    entry["last_checked"] = today.isoformat()
    report["updated"].append({"year": year, "param": label, "value": fmt(d.value), "status": d.status, "reason": d.reason})
    return True


def derive(data, year, today, report):
    """Başka değerlerden hesaplanan parametreler. SGK tavanı = brüt asgari ücret x kat sayı."""
    sal = data["years"][year].get("salary", {})
    gross, mult, ceiling = sal.get("minimum_wage_gross_monthly"), sal.get("sgk_ceiling_multiplier"), sal.get("sgk_ceiling_monthly")
    if not (usable(gross) and usable(mult) and ceiling is not None):
        return False
    value = round(gross["value"] * mult["value"], 2)
    status = "verified" if gross["status"] == mult["status"] == "verified" else "announced"
    if ceiling.get("value") == value and ceiling.get("status") == status:
        return False
    ceiling.update({
        "value": value, "status": status, "source_url": gross["source_url"],
        "effective_date": gross.get("effective_date") or f"{year}-01-01", "last_checked": today.isoformat(),
        "derived_from": ["minimum_wage_gross_monthly", "sgk_ceiling_multiplier"], "auto_updated": today.isoformat(),
    })
    report["updated"].append({"year": year, "param": "sgk_ceiling_monthly", "value": fmt(value), "status": status,
                              "reason": "Brüt asgari ücret x SGK tavan kat sayısı"})
    return True


def apply_fuel(data, year, fuel_decisions, today, report):
    section = data["years"][year].get("courier", {})
    changed = False
    for kind, (value, quotes, problem) in fuel_decisions.items():
        entry = section.get(FUEL_PARAMS[kind])
        if entry is None:
            continue
        if problem:
            # Bir şirketin sayfası geçici olarak açılmadıysa bildirim açma, sadece not düş
            target = "skipped" if problem.startswith("Yalnızca") else "conflicts"
            report[target].append({"year": year, "param": FUEL_PARAMS[kind], "reason": problem})
            continue
        entry["last_checked"] = today.isoformat()
        entry["quotes"] = quotes
        if entry.get("value") != value or entry.get("status") != "verified":
            entry.update({"value": value, "status": "verified", "source_url": quotes[0]["url"],
                          "effective_date": today.isoformat(), "auto_updated": today.isoformat()})
            report["updated"].append({"year": year, "param": FUEL_PARAMS[kind], "value": fmt(value), "status": "verified",
                                      "reason": "Şirket fiyatlarının ortalaması: " + ", ".join(f"{q['name']} {q['value']}" for q in quotes)})
        changed = True
    return changed


def update_inflation(fetcher, today, report):
    """Yıl sonu enflasyon serisini TCMB'nin resmî tablosundan tamamlar."""
    data = json.loads(INFLATION.read_text(encoding="utf-8"))
    try:
        rows = cpi_table.parse_table(fetcher(cpi_table.URL))
        report["sources"].append({"source": cpi_table.NAME, "ok": True, "items": len(rows)})
    except Exception as e:  # noqa: BLE001 - kaynak açılmazsa hiçbir şey değişmez
        report["sources"].append({"source": cpi_table.NAME, "ok": False, "error": f"{type(e).__name__}: {e}"[:200]})
        return False, data
    before = data.get("last_checked")
    changed, updated, conflicts = cpi_table.apply_table(data, rows, today)
    for u in updated:
        report["updated"].append({"year": u["param"][-4:], "param": "cpi_annual_december", "value": fmt(u["value"]),
                                  "status": "verified", "reason": "TCMB resmî TÜFE tablosu"})
    for c in conflicts:
        report["conflicts"].append({"year": c["param"][-4:], "param": "cpi_annual_december", "reason": c["reason"]})
    return changed or before != data.get("last_checked"), data


def run(write=False, today=None, fetcher=fetch):
    today = today or datetime.date.today()
    data = json.loads(PARAMS.read_text(encoding="utf-8"))
    sources = json.loads(SOURCES.read_text(encoding="utf-8"))["sources"]
    # Geçen yıl da dahil: Aralık enflasyonu Ocak'ta açıklanır
    target_years = [y for y in (today.year - 1, today.year, today.year + 1) if str(y) in data["years"]]

    findings, status, watch = collect(sources, target_years, today, fetcher)
    findings_evds, evds_status = collect_evds(target_years)
    findings += findings_evds
    status += evds_status
    quotes, fuel_status = collect_fuel(fetcher)
    report = {"run_at": datetime.datetime.now().isoformat(timespec="seconds"), "sources": status + fuel_status,
              "findings": len(findings), "updated": [], "conflicts": [], "skipped": [], "watch": watch}
    changed = False
    for year in target_years:
        decisions = decide([f for y, f in findings if y == year])
        changed |= apply_decisions(data, str(year), decisions, today, report)
        changed |= derive(data, str(year), today, report)
    if str(today.year) in data["years"]:
        changed |= apply_fuel(data, str(today.year), decide_fuel(quotes), today, report)

    infl_changed, infl = update_inflation(fetcher, today, report)

    if write:
        if infl_changed:
            INFLATION.write_text(json.dumps(infl, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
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
    for w in report["watch"]:
        print(f"  KONTROL ET: Resmî Gazete'de '{w['topic']}' ile ilgili düzenleme var: {w['url']}")
    for s in report["skipped"]:
        print(f"  bekleniyor {s['year']} {s['param']}: {s['reason']}")
    if not (report["updated"] or report["conflicts"] or report["skipped"] or report["watch"]):
        print("  Yeni açıklanmış bir rakam yok; hiçbir şey değişmedi.")
    if not write:
        print("(Deneme modu: dosyaya bir şey yazılmadı. Yazmak için --write ekleyin.)")
    elif changed:
        print("parameters.json güncellendi.")


if __name__ == "__main__":
    write = "--write" in sys.argv
    report, changed = run(write=write)
    print_report(report, changed, write)
    sys.exit(2 if (report["conflicts"] or report["watch"]) else 0)
