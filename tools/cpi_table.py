"""TCMB'nin resmî TÜFE tablosundan yıl sonu (Aralık) yıllık enflasyonu okur ve data/inflation.json'ı günceller.

Kaynak tek ve resmîdir (TCMB, TÜİK verisini yayımlar). Kurallar:
- Yeni bir yılın Aralık değeri ilk kez görülünce eklenir.
- Kayıtlı bir değer tabloda farklı görünürse DEĞİŞTİRİLMEZ, "çelişki" olarak bildirilir.
- Mantıksız değerler (−%50 altı, %300 üstü) alınmaz.
"""
import re

URL = "https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Enflasyon+Verileri/Tuketici+Fiyatlari"
NAME = "TCMB: Tüketici fiyatları (TÜFE yıllık % değişim)"
ROW_RE = re.compile(r"(\d{2})-(\d{4})\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)")


def parse_table(html_text):
    """Sayfadaki satırlardan {"2025-12": 0.3089, ...} (yıllık değişim, oran olarak)."""
    text = re.sub(r"<[^>]+>", " ", html_text)
    text = re.sub(r"&nbsp;|\s+", " ", text)
    out = {}
    for m in ROW_RE.finditer(text):
        month, year, annual = int(m.group(1)), int(m.group(2)), float(m.group(3))
        if not (1 <= month <= 12 and 2000 <= year <= 2100) or not (-50 < annual < 300):
            continue
        out[f"{year}-{month:02d}"] = round(annual / 100, 6)
    return out


def apply_table(data, rows, today):
    """data = inflation.json içeriği. (değişti_mi, güncellenenler, çelişkiler) döner."""
    updated, conflicts = [], []
    if not rows:
        return False, updated, conflicts
    dec = data.setdefault("annual_december", {})
    changed = False
    for key, rate in sorted(rows.items()):
        year, month = key.split("-")
        if month != "12":
            continue
        if year not in dec:
            dec[year] = rate
            updated.append({"param": f"enflasyon {year}", "value": rate})
            changed = True
        elif abs(dec[year] - rate) > 1e-9:
            conflicts.append({"param": f"enflasyon {year}", "reason": f"Kayıtlı {dec[year]}, TCMB tablosunda {rate}"})
    latest = max(rows)
    if data.get("latest", {}).get("month") != latest or data["latest"].get("annual") != rows[latest]:
        data["latest"] = {"month": latest, "annual": rows[latest]}
        changed = True
    data["last_checked"] = today.isoformat()
    return changed, updated, conflicts
