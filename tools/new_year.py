"""Yeni bir yıl ekler (ör. 2028). Hiçbir şey kurmaz.

Kullanım:  python tools/new_year.py 2028

Ne yapar: data/parameters.json içindeki en son yılın yapısını kopyalar,
tüm değerleri boşaltır (null) ve hepsini "needs_verification" yapar.
Sonra yalnızca yeni yılın değerlerini doldurursunuz; site yeni yılı
yıl seçicide kendiliğinden gösterir. Varsayılan yılı değiştirmek için
site.json içindeki "default_year" değerini güncelleyin.
"""
import copy
import json
import sys
from pathlib import Path

PARAMS = Path(__file__).resolve().parent.parent / "data" / "parameters.json"


def blank(entry, new_year, old_year):
    e = copy.deepcopy(entry)
    v = e.get("value")
    if isinstance(v, dict):  # aylık tablo: "2027-01" -> "2028-01"
        e["value"] = {k.replace(old_year, new_year, 1): None for k in v}
    else:
        e["value"] = None
    e["source_url"] = None
    e["effective_date"] = None
    e["last_checked"] = None
    e["status"] = "needs_verification"
    return e


def add_year(new_year):
    data = json.loads(PARAMS.read_text(encoding="utf-8"))
    years = data["years"]
    if new_year in years:
        raise SystemExit(f"{new_year} zaten var, hiçbir şey değiştirilmedi.")
    template_year = max(years, key=int)
    years[new_year] = {
        section: {k: blank(v, new_year, template_year) for k, v in params.items()}
        for section, params in years[template_year].items()
    }
    PARAMS.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Tamam: {new_year} eklendi ({template_year} yapısı kopyalandı, tüm değerler boş).")


if __name__ == "__main__":
    if len(sys.argv) != 2 or not sys.argv[1].isdigit() or len(sys.argv[1]) != 4:
        raise SystemExit("Kullanım: python tools/new_year.py 2028")
    add_year(sys.argv[1])
