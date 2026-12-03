"""Otomatik güncelleme testleri. Çalıştırma:  python -m unittest discover -s tests_py

DİKKAT: Buradaki haber cümleleri ve rakamlar UYDURMADIR; yalnızca kuralları dener.
"""
import copy
import datetime
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from extract import RULES, Finding, decide, extract, parse_amounts, tr_lower  # noqa: E402
from update_data import apply_decisions, collect, parse_feed  # noqa: E402

MW = RULES[0]
TODAY = datetime.date(2026, 12, 20)


def ex(text, year=2027, ctx=None):
    return [(k, v) for k, v, _ in extract(text, MW, year, ctx)]


class ExtractTests(unittest.TestCase):
    def test_kesin_net(self):
        self.assertEqual(ex("2027 yılı asgari ücret net 40.000 TL oldu."), [("net", 40000)])

    def test_kesin_brut_kurus(self):
        self.assertEqual(ex("Asgari ücret brüt 47.058,82 lira olarak belirlendi.", ctx=2027), [("gross", 47058.82)])

    def test_bin_lira_yazimi(self):
        self.assertEqual(ex("2027 asgari ücreti net 40 bin 500 liraya yükseldi."), [("net", 40500)])

    def test_beklenen_asla_alinmaz(self):
        self.assertEqual(ex("2027 asgari ücretin net 40.000 TL olması bekleniyor."), [])
        self.assertEqual(ex("Kulis: 2027 asgari ücret net 40.000 TL oldu."), [])
        self.assertEqual(ex("Uzmanlar hesapladı: 2027 asgari ücret net 41.000 TL oldu."), [])

    def test_talep_ve_teklif_alinmaz(self):
        self.assertEqual(ex("Sendika 2027 için asgari ücretin net 50.000 lira olmasını talep etti, açıklandı."), [])
        self.assertEqual(ex("İşveren 2027 asgari ücret için 38.000 TL teklif etti, açıklandı."), [])

    def test_soru_cumlesi_alinmaz(self):
        self.assertEqual(ex("2027 asgari ücret net 40.000 TL oldu mu?"), [])

    def test_kesinlesme_ifadesi_yoksa_alinmaz(self):
        self.assertEqual(ex("2027 asgari ücret net 40.000 TL."), [])

    def test_gecmis_tutar_alinmaz(self):
        got = ex("2027 asgari ücreti net 40.000 TL oldu, geçen yıl 28.075,50 liraydı.")
        self.assertEqual(got, [("net", 40000)])

    def test_baska_yil_alinmaz(self):
        self.assertEqual(ex("2026 asgari ücret net 28.075,50 TL oldu."), [])

    def test_yil_yazmayan_haber_tarihine_gore(self):
        self.assertEqual(ex("Asgari ücret belli oldu: net 40.000 lira oldu.", ctx=2027), [("net", 40000)])
        self.assertEqual(ex("Asgari ücret belli oldu: net 40.000 lira oldu.", ctx=2026), [])

    def test_net_brut_belirsizse_alinmaz(self):
        self.assertEqual(ex("2027 asgari ücret 40.000 TL oldu."), [])

    def test_buyuk_I_turkce(self):
        self.assertEqual(tr_lower("ASGARİ ÜCRET BELLİ OLDU"), "asgari ücret belli oldu")
        self.assertEqual(ex("ASGARİ ÜCRET 2027 NET 40.000 TL OLDU."), [("net", 40000)])

    def test_yuzde_tutar_sanilmaz(self):
        self.assertEqual(parse_amounts("yüzde 27 zam"), [])


def F(value, source, official=False, param="minimum_wage_net_monthly"):
    return Finding(param=param, section="salary", value=value, source=source, url="https://x/" + source,
                   official=official, sentence="test")


class DecideTests(unittest.TestCase):
    def test_uc_haber_ayni_rakam_announced(self):
        d = decide([F(40000, "A"), F(40000, "B"), F(40000, "C")])[0]
        self.assertEqual((d.value, d.status, d.conflict), (40000, "announced", False))

    def test_ayni_kurumun_tekrarlari_tek_sayilir(self):
        d = decide([F(40000, "A"), F(40000, "A"), F(40000, "B")])[0]
        self.assertIsNone(d.value)

    def test_resmi_kaynak_verified(self):
        d = decide([F(40000, "Bakanlık", official=True)])[0]
        self.assertEqual((d.value, d.status), (40000, "verified"))
        self.assertTrue(d.sources[0]["official"])

    def test_celiskide_hicbir_sey_degismez(self):
        d = decide([F(40000, "A"), F(40000, "B"), F(41000, "C"), F(41000, "D")])[0]
        self.assertTrue(d.conflict)
        self.assertIsNone(d.value)

    def test_resmi_kaynakla_celisen_haber(self):
        d = decide([F(40000, "A"), F(40000, "B"), F(40000, "C"), F(41000, "Bakanlık", official=True)])[0]
        self.assertTrue(d.conflict)

    def test_tek_yazim_hatasi_cogunlugu_bozmaz(self):
        d = decide([F(40000, "A"), F(40000, "B"), F(40000, "C"), F(4000.0, "D")])[0]
        self.assertEqual(d.value, 40000)


def make_data(gross_2026=33030.0, rates=(0.14, 0.01)):
    def p(v=None, status="needs_verification"):
        return {"value": v, "source_url": None, "effective_date": None, "last_checked": None, "status": status}

    def salary(g):
        return {"minimum_wage_gross_monthly": p(g), "minimum_wage_net_monthly": p(),
                "sgk_employee_rate": p(rates[0]), "unemployment_employee_rate": p(rates[1])}
    return {"years": {"2026": {"salary": salary(gross_2026)}, "2027": {"salary": salary(None)}}}


def report():
    return {"updated": [], "conflicts": [], "skipped": []}


class ApplyTests(unittest.TestCase):
    """Not: 0.14 / 0.01 oranları burada yalnızca test girdisidir."""

    def test_yalniz_net_aciklanirsa_brut_turetilir(self):
        data, r = make_data(), report()
        ds = decide([F(40000, "A"), F(40000, "B"), F(40000, "C")])
        self.assertTrue(apply_decisions(data, "2027", ds, TODAY, r))
        sal = data["years"]["2027"]["salary"]
        self.assertEqual(sal["minimum_wage_net_monthly"]["value"], 40000)
        g = sal["minimum_wage_gross_monthly"]["value"]
        self.assertAlmostEqual(g - round(g * 0.14, 2) - round(g * 0.01, 2), 40000, places=2)
        self.assertEqual(sal["minimum_wage_net_monthly"]["status"], "announced")
        self.assertEqual(len(sal["minimum_wage_net_monthly"]["sources"]), 3)

    def test_net_brut_tutmazsa_yazilmaz(self):
        data, r = make_data(), report()
        ds = decide([F(40000, "Bakanlık", True), F(50000, "Bakanlık", True, "minimum_wage_gross_monthly")])
        self.assertFalse(apply_decisions(data, "2027", ds, TODAY, r))
        self.assertEqual(len(r["conflicts"]), 1)
        self.assertIsNone(data["years"]["2027"]["salary"]["minimum_wage_net_monthly"]["value"])

    def test_mantik_disi_dusus_reddedilir(self):
        data, r = make_data(), report()
        ds = decide([F(20000, "Bakanlık", True, "minimum_wage_gross_monthly")])
        self.assertFalse(apply_decisions(data, "2027", ds, TODAY, r))
        self.assertIn("Mantık dışı", r["conflicts"][0]["reason"])

    def test_dogrulanmis_deger_haberle_degismez(self):
        data, r = make_data(), report()
        e = data["years"]["2027"]["salary"]["minimum_wage_net_monthly"]
        e.update(value=40000, status="verified")
        ds = decide([F(40500, "A"), F(40500, "B"), F(40500, "C")])
        apply_decisions(data, "2027", ds, TODAY, r)
        self.assertEqual(e["value"], 40000)
        self.assertEqual(len(r["conflicts"]), 1)

    def test_announced_resmi_gelince_verified_olur(self):
        data, r = make_data(), report()
        e = data["years"]["2027"]["salary"]["minimum_wage_net_monthly"]
        e.update(value=40000, status="announced")
        ds = decide([F(40000, "Bakanlık", True), F(40000, "A")])
        self.assertTrue(apply_decisions(data, "2027", ds, TODAY, r))
        self.assertEqual(e["status"], "verified")
        self.assertEqual(e["source_url"], "https://x/Bakanlık")


RSS = """<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Asgari ücret belli oldu</title><description>&lt;p&gt;2027 yılı asgari ücret net 40.000 TL oldu.&lt;/p&gt;</description>
<link>https://haber.example/1</link><pubDate>Fri, 18 Dec 2026 10:00:00 +0300</pubDate></item>
<item><title>Asgari ücret ne kadar olacak?</title><description>2027 asgari ücretin net 45.000 TL olması bekleniyor.</description>
<link>https://haber.example/2</link><pubDate>Fri, 18 Dec 2026 09:00:00 +0300</pubDate></item>
</channel></rss>"""


class CollectTests(unittest.TestCase):
    def test_rss_okuma_ve_ayni_grup_tek_kaynak(self):
        items = parse_feed(RSS)
        self.assertEqual(len(items), 2)
        sources = [
            {"name": "X Ekonomi", "group": "X", "url": "u1", "type": "feed", "official": False},
            {"name": "X Manşet", "group": "X", "url": "u2", "type": "feed", "official": False},
            {"name": "Y", "url": "u3", "type": "feed", "official": False},
            {"name": "Bozuk", "url": "u4", "type": "feed", "official": False},
        ]

        def fake(url):
            if url == "u4":
                raise OSError("bağlantı yok")
            return RSS

        findings, status = collect(sources, [2027], TODAY, fake)
        self.assertEqual({f.value for _, f in findings}, {40000})   # "bekleniyor" alınmadı
        self.assertEqual({f.source for _, f in findings}, {"X", "Y"})
        self.assertFalse(status[3]["ok"])
        d = decide([f for _, f in findings])[0]
        self.assertIsNone(d.value)  # yalnızca 2 bağımsız kaynak: yetmez


if __name__ == "__main__":
    unittest.main()
