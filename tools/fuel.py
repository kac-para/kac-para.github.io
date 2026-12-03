"""Akaryakıt pompa fiyatları (İstanbul). Şirketlerin kendi yayımladığı fiyatlar okunur.

Kural: En az iki şirketin fiyatı okunmalı ve birbirine en fazla %4 uzak olmalı.
Değer = iki şirketin ortalaması. Tutmazsa eski değer kalır, bildirim açılır.
"""
import json
import re
import statistics

OPET_URL = "https://api.opet.com.tr/api/fuelprices/prices?ProvinceCode=34&IncludeAllProducts=true"
PO_URL = "https://www.petrolofisi.com.tr/akaryakit-fiyatlari"
MAX_SPREAD = 0.04
# Makul aralık (TL/litre). Bunun dışındaki bir okuma hatadır.
MIN_PRICE, MAX_PRICE = 10, 500

PARAMS = {"gasoline": "fuel_price_gasoline_istanbul", "diesel": "fuel_price_diesel_istanbul"}


def parse_opet(body):
    """Opet: ilçe ilçe fiyatların ortancası."""
    data = json.loads(body)
    out = {"gasoline": [], "diesel": []}
    for district in data:
        for p in district.get("prices", []):
            name = p.get("productName", "").lower()
            amount = p.get("amount")
            if not isinstance(amount, (int, float)):
                continue
            if "benzin" in name:
                out["gasoline"].append(amount)
            elif "motorin" in name and "ultra" in name:
                out["diesel"].append(amount)
    return {k: round(statistics.median(v), 2) for k, v in out.items() if v}


def parse_po(body):
    """Petrol Ofisi: 'ISTANBUL' satırlarındaki KDV dahil fiyatların ortancası."""
    out = {"gasoline": [], "diesel": []}
    for row in re.findall(r'<tr[^>]*data-disctrict-name="ISTANBUL[^"]*"[^>]*>(.*?)</tr>', body, re.S):
        cells = re.findall(r'<span class="with-tax">\s*([\d.]+)\s*</span>', row)
        if len(cells) >= 2:
            out["gasoline"].append(float(cells[0]))
            out["diesel"].append(float(cells[1]))
    return {k: round(statistics.median(v), 2) for k, v in out.items() if v}


SOURCES = [
    {"name": "Opet", "url": OPET_URL, "parse": parse_opet},
    {"name": "Petrol Ofisi", "url": PO_URL, "parse": parse_po},
]


def collect_fuel(fetcher):
    quotes, status = {"gasoline": [], "diesel": []}, []
    for src in SOURCES:
        try:
            prices = src["parse"](fetcher(src["url"]))
            status.append({"source": src["name"], "ok": True, "items": len(prices)})
        except Exception as e:
            status.append({"source": src["name"], "ok": False, "error": f"{type(e).__name__}: {e}"[:200]})
            continue
        for k, v in prices.items():
            if MIN_PRICE <= v <= MAX_PRICE:
                quotes[k].append({"name": src["name"], "url": src["url"], "value": v})
    return quotes, status


def decide_fuel(quotes):
    """Her yakıt türü için (değer, kaynaklar, sorun) döner."""
    out = {}
    for kind, qs in quotes.items():
        if len(qs) < 2:
            out[kind] = (None, qs, f"Yalnızca {len(qs)} şirketin fiyatı okunabildi (en az 2 gerekli).")
            continue
        values = [q["value"] for q in qs]
        lo, hi = min(values), max(values)
        if (hi - lo) / lo > MAX_SPREAD:
            out[kind] = (None, qs, f"Şirket fiyatları çok farklı: {values}")
            continue
        out[kind] = (round(sum(values) / len(values), 2), qs, None)
    return out
