"""TCMB EVDS: resmî TÜFE endeksi (2003=100). Anahtar gerekir (TCMB sitesinden ücretsiz).

Anahtar GitHub'da "EVDS_API_KEY" adlı gizli ayar (secret) olarak verilir. Anahtar yoksa
bu modül hiçbir şey yapmaz; kira ve emekli oranları yalnızca haberlerden izlenir.

Endeksten kanundaki formüllerle hesaplananlar:
- Kira artış üst sınırı = son 12 ayın endeks ortalaması / önceki 12 ayın ortalaması - 1
- SSK/Bağ-Kur emekli zammı (Ocak) = Aralık endeksi / Haziran endeksi - 1
- SSK/Bağ-Kur emekli zammı (Temmuz) = Haziran endeksi / önceki Aralık endeksi - 1
"""
import json
import os
import urllib.request

SERIES = "TP.FG.J0"
URL = ("https://evds3.tcmb.gov.tr/igmevdsms-dis/series={s}&startDate=01-01-{y0}&endDate=31-12-{y1}"
       "&type=json&frequency=5")
SOURCE_NAME = "TCMB EVDS (TÜFE endeksi)"
SOURCE_URL = "https://evds3.tcmb.gov.tr/"


def key():
    return os.environ.get("EVDS_API_KEY", "").strip()


def fetch_index(year_from, year_to, api_key):
    req = urllib.request.Request(URL.format(s=SERIES, y0=year_from, y1=year_to),
                                 headers={"key": api_key, "User-Agent": "rate-checker/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return parse_index(r.read().decode("utf-8"))


def parse_index(body):
    """EVDS cevabından {"2026-11": 1234.56, ...} sözlüğü."""
    data = json.loads(body)
    col = SERIES.replace(".", "_")
    out = {}
    for item in data.get("items", []):
        raw, date = item.get(col), str(item.get("Tarih", ""))
        if raw in (None, "", "null") or "-" not in date:
            continue
        y, m = date.split("-")[:2]
        out[f"{int(y)}-{int(m):02d}"] = float(raw)
    return out


def _key(y, m):
    total = y * 12 + (m - 1)
    return f"{total // 12}-{total % 12 + 1:02d}"


def avg12_change(index, y, m):
    """Ay (y, m) için 12 aylık ortalamalara göre değişim. Veri eksikse None."""
    cur = [index.get(_key(y, m - i)) for i in range(12)]
    prev = [index.get(_key(y, m - 12 - i)) for i in range(12)]
    if None in cur or None in prev:
        return None
    return round(sum(cur) / sum(prev) - 1, 4)


def six_month_change(index, end_y, end_m):
    a, b = index.get(_key(end_y, end_m)), index.get(_key(end_y, end_m - 6))
    if a is None or b is None:
        return None
    return round(a / b - 1, 4)


def computed_values(index, years):
    """(yıl, bölüm, parametre, değer, alt_anahtar) listesi."""
    out = []
    for year in years:
        for m in range(1, 13):
            v = avg12_change(index, year, m)
            if v is not None:
                out.append((year, "rent", "cpi_12m_average_change", v, f"{year}-{m:02d}"))
        jan = six_month_change(index, year - 1, 12)
        if jan is not None:
            out.append((year, "retiree", "ssk_bagkur_increase_rate_jan", jan, None))
        jul = six_month_change(index, year, 6)
        if jul is not None:
            out.append((year, "retiree", "ssk_bagkur_increase_rate_jul", jul, None))
    return out
