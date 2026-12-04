"""Otomatik güncelleme testleri. Çalıştırma:  python -m unittest discover -s tests_py

DİKKAT: Buradaki haber cümleleri ve rakamlar UYDURMADIR; yalnızca kuralları dener.
"""
import copy
import datetime
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from extract import (RULES, Finding, decide, extract, parse_amounts, parse_brackets,  # noqa: E402
                     tariff_year, tr_lower, watch_hits)
from fuel import decide_fuel, parse_opet, parse_po  # noqa: E402
import evds  # noqa: E402
from update_data import apply_decisions, collect, collect_evds, context_year, derive, parse_feed  # noqa: E402

RULE = {r.name: r for r in RULES}
MW = RULE["Asgari ücret"]
TODAY = datetime.date(2026, 12, 20)


def ex(text, year=2027, ctx=None):
    return [(k, v) for k, v, *_ in extract(text, MW, year, ctx)]


def exr(rule_name, text, year, pub):
    """(etiket, değer, ay) listesi"""
    return [(k, v, sub) for k, v, _, sub in extract(text, RULE[rule_name], year, context_year(pub), pub)]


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
                "sgk_employee_rate": p(rates[0], "verified"), "unemployment_employee_rate": p(rates[1], "verified")}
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

        findings, status, watch = collect(sources, [2027], TODAY, fake)
        self.assertEqual(watch, [])
        self.assertEqual({f.value for _, f in findings}, {40000})   # "bekleniyor" alınmadı
        self.assertEqual({f.source for _, f in findings}, {"X", "Y"})
        self.assertFalse(status[3]["ok"])
        d = decide([f for _, f in findings])[0]
        self.assertIsNone(d.value)  # yalnızca 2 bağımsız kaynak: yetmez


class RentCpiTests(unittest.TestCase):
    PUB = datetime.date(2026, 12, 3)

    def test_kira_artis_orani_ay_ile(self):
        got = exr("Kira artış oranı (TÜFE 12 aylık ortalama)", "Kasım ayı kira artış oranı yüzde 34,88 oldu.", 2026, self.PUB)
        self.assertEqual(got, [("value", 0.3488, "2026-11")])

    def test_ocakta_aciklanan_aralik_gecen_yila_yazilir(self):
        pub = datetime.date(2027, 1, 5)
        got = exr("Kira artış oranı (TÜFE 12 aylık ortalama)", "Aralık ayı kira artış oranı %33,10 olarak belli oldu.", 2026, pub)
        self.assertEqual(got, [("value", 0.331, "2026-12")])

    def test_yillik_enflasyon_karismaz(self):
        text = "Kasım ayında yıllık enflasyon yüzde 30,1 oldu, 12 aylık ortalamalara göre artış yüzde 34,88 oldu."
        got = exr("Kira artış oranı (TÜFE 12 aylık ortalama)", text, 2026, self.PUB)
        self.assertEqual(got, [("value", 0.3488, "2026-11")])

    def test_baska_ay_gecen_cumle_alinmaz(self):
        text = "Ekim ve Kasım ayı kira artış oranı yüzde 34,88 oldu."
        self.assertEqual(exr("Kira artış oranı (TÜFE 12 aylık ortalama)", text, 2026, self.PUB), [])

    def test_gercek_haber_kalibi_ay_adi_yok(self):
        # 3 Aralık 2026'da Habertürk'te geçen kalıp (rakam testte değiştirildi)
        text = "12 aylık enflasyon ortalamasının baz alındığı tavan zam oranı yüzde 31,50 oldu"
        got = exr("Kira artış oranı (TÜFE 12 aylık ortalama)", text, 2026, self.PUB)
        self.assertEqual(got, [("value", 0.315, "2026-11")])

    def test_uygulama_ayi_adiyla_yazilan(self):
        text = "Aralık ayı kira zam oranı yüzde 31,50 oldu."
        got = exr("Kira artış oranı (TÜFE 12 aylık ortalama)", text, 2026, self.PUB)
        self.assertEqual(got, [("value", 0.315, "2026-11")])

    def test_ayin_3unden_once_onceki_ay(self):
        got = exr("Kira artış oranı (TÜFE 12 aylık ortalama)", "Kira artış oranı yüzde 33 oldu.", 2026, datetime.date(2026, 12, 2))
        self.assertEqual(got, [("value", 0.33, "2026-10")])

    def test_ay_ay_ayri_yazilir(self):
        data = {"years": {"2026": {"rent": {"cpi_12m_average_change": {
            "value": {"2026-10": None, "2026-11": None}, "status": "needs_verification", "source_url": None, "last_checked": None}}}}}
        f = lambda v, s: Finding(param="cpi_12m_average_change", section="rent", value=v, source=s, url="https://x/" + s,
                                 official=False, sentence="t", subkey="2026-11", grows_yearly=False)
        r = report()
        self.assertTrue(apply_decisions(data, "2026", decide([f(0.3488, "A"), f(0.3488, "B"), f(0.3488, "C")]), TODAY, r))
        e = data["years"]["2026"]["rent"]["cpi_12m_average_change"]
        self.assertEqual(e["value"]["2026-11"], 0.3488)
        self.assertIsNone(e["value"]["2026-10"])
        self.assertEqual(e["months"]["2026-11"]["status"], "announced")
        self.assertEqual(e["status"], "announced")


class RetireeTests(unittest.TestCase):
    def test_ssk_ocak_zammi(self):
        got = exr("Emekli zammı", "SSK ve Bağ-Kur emeklilerinin Ocak zammı yüzde 16,67 oldu.", 2027, datetime.date(2027, 1, 3))
        self.assertEqual(got, [("ssk_jan", 0.1667, None)])

    def test_memur_emeklisi_temmuz(self):
        got = exr("Emekli zammı", "2027 Temmuz memur emeklisi zammı yüzde 11,2 olarak belli oldu.", 2027, datetime.date(2027, 7, 3))
        self.assertEqual(got, [("civil_jul", 0.112, None)])

    def test_ssk_ve_memur_ayni_cumlede_alinmaz(self):
        text = "Ocak zammı SSK emeklisine yüzde 16 ve memur emeklisine yüzde 11 oldu."
        self.assertEqual(exr("Emekli zammı", text, 2027, datetime.date(2027, 1, 3)), [])

    def test_beklenen_emekli_zammi_alinmaz(self):
        text = "SSK ve Bağ-Kur emeklilerine Ocak'ta yüzde 17 zam yapılması bekleniyor, açıklandı."
        self.assertEqual(exr("Emekli zammı", text, 2027, datetime.date(2026, 12, 20)), [])

    def test_ara_donem_zammi_alinmaz(self):
        text = "Temmuz-kasım aylarını kapsayan 5 aylık dönemde SSK ve Bağ-Kur emeklisinin zam oranı yüzde 12,10 oldu."
        self.assertEqual(exr("Emekli zammı", text, 2027, datetime.date(2026, 12, 3)), [])

    def test_ara_donem_yaziyla_alinmaz(self):
        # Gerçek CNN Türk cümlesi (3 Aralık 2026): "beş aylık" yazıyla
        text = ("Kasım ayında aylık enflasyonun yüzde 1,11 olarak gerçekleşmesiyle SSK ve Bağ-Kur "
                "emeklilerinin beş aylık zam oranı yüzde 9,49'a yükseldi.")
        self.assertEqual(exr("Emekli zammı", text, 2027, datetime.date(2026, 12, 3)), [])

    def test_bayram_ikramiyesi(self):
        got = exr("Bayram ikramiyesi", "2027 bayram ikramiyesi 5.000 TL olarak belirlendi.", 2027, datetime.date(2027, 3, 1))
        self.assertEqual(got, [("value", 5000, None)])

    def test_en_dusuk_emekli_ayligi(self):
        got = exr("En düşük emekli aylığı", "2027 en düşük emekli aylığı 20.000 lira oldu.", 2027, datetime.date(2027, 1, 10))
        self.assertEqual(got, [("value", 20000, None)])

    def test_kidem_tavani_ocak(self):
        got = exr("Kıdem tazminatı tavanı", "Ocak 2027 kıdem tazminatı tavanı 80.000,50 TL olarak belirlendi.",
                  2027, datetime.date(2027, 1, 6))
        self.assertEqual(got, [("jan", 80000.5, None)])

    def test_kidem_tavani_temmuz_yayin_tarihinden(self):
        got = exr("Kıdem tazminatı tavanı", "Yeni dönemde kıdem tazminatı tavanı 90.000 lira oldu.",
                  2027, datetime.date(2027, 7, 4))
        self.assertEqual(got, [("jul", 90000, None)])

    def test_kidem_tavani_beklenen_alinmaz(self):
        got = exr("Kıdem tazminatı tavanı", "Ocak 2027 kıdem tazminatı tavanının 85.000 TL olması bekleniyor.",
                  2027, datetime.date(2026, 12, 20))
        self.assertEqual(got, [])


# Kendi içinde tutarlı, UYDURMA bir tarife metni (gerçek rakamlar değildir)
TARIFF = ("2027 yılında elde edilen gelirlere uygulanacak tarife: 100.000 TL'ye kadar %15, "
          "250.000 TL'nin 100.000 TL'si için 15.000 TL (ücret gelirlerinde 300.000 TL'nin 100.000 TL'si için 15.000 TL), fazlası %20, "
          "900.000 TL'nin 250.000 TL'si için 45.000 TL (ücret gelirlerinde 1.000.000 TL'nin 300.000 TL'si için 55.000 TL), fazlası %27, "
          "3.000.000 TL'nin 900.000 TL'si için 220.500 TL (ücret gelirlerinde 3.000.000 TL'nin 1.000.000 TL'si için 244.000 TL), fazlası %35, "
          "3.000.000 TL'den fazlasının 3.000.000 TL'si için 955.500 TL (ücret gelirlerinde 3.000.000 TL'den fazlasının 3.000.000 TL'si için 944.000 TL), fazlası %40")


class BracketTests(unittest.TestCase):
    def test_ucret_tarifesi_okunur(self):
        self.assertEqual(parse_brackets(TARIFF), (
            (100000, 0.15), (300000, 0.20), (1000000, 0.27), (3000000, 0.35), (None, 0.40)))
        self.assertEqual(tariff_year(TARIFF), 2027)

    def test_tutmayan_vergi_tutari_reddedilir(self):
        bozuk = TARIFF.replace("55.000 TL)", "56.000 TL)")
        self.assertIsNone(parse_brackets(bozuk))

    def test_tarife_yoksa_bos(self):
        self.assertIsNone(parse_brackets("Gelir vergisi dilimleri belli oldu."))

    def test_tarife_sadece_resmi_kaynaktan(self):
        src_news = {"name": "Haber", "url": "u", "type": "html", "official": False}
        src_rg = {"name": "Resmî Gazete", "url": "u", "type": "html", "official": True}
        f_news, _, _ = collect([src_news], [2027], TODAY, lambda u: TARIFF)
        f_rg, _, _ = collect([src_rg], [2027], TODAY, lambda u: TARIFF)
        self.assertFalse(any(f.param == "income_tax_brackets_wage" for _, f in f_news))
        self.assertTrue(any(f.param == "income_tax_brackets_wage" for _, f in f_rg))
        d = decide([f for _, f in f_rg])[0]
        self.assertEqual(d.status, "verified")

    def test_resmi_gazete_alarm(self):
        self.assertEqual(watch_hits("Harçlar Kanunu Genel Tebliği (Sıra No: 99)"), ["Tapu harcı oranı / döner sermaye"])
        self.assertEqual(watch_hits("Bugün yayımlanan atama kararları"), [])


class DeriveTests(unittest.TestCase):
    def test_sgk_tavani_hesaplanir(self):
        def p(v, st):
            return {"value": v, "status": st, "source_url": "https://x", "effective_date": None, "last_checked": None}
        data = {"years": {"2027": {"salary": {
            "minimum_wage_gross_monthly": p(40000, "verified"), "sgk_ceiling_multiplier": p(9, "verified"),
            "sgk_ceiling_monthly": p(None, "needs_verification")}}}}
        self.assertTrue(derive(data, "2027", TODAY, report()))
        c = data["years"]["2027"]["salary"]["sgk_ceiling_monthly"]
        self.assertEqual((c["value"], c["status"]), (360000, "verified"))

    def test_kat_sayi_yoksa_dokunmaz(self):
        data = {"years": {"2027": {"salary": {
            "minimum_wage_gross_monthly": {"value": 40000, "status": "verified"},
            "sgk_ceiling_multiplier": {"value": None, "status": "needs_verification"},
            "sgk_ceiling_monthly": {"value": None, "status": "needs_verification"}}}}}
        self.assertFalse(derive(data, "2027", TODAY, report()))


OPET = '[{"districtName":"A","prices":[{"productName":"Kurşunsuz Benzin 95","amount":72.49},{"productName":"Motorin UltraForce","amount":91.22}]},' \
       '{"districtName":"B","prices":[{"productName":"Kurşunsuz Benzin 95","amount":72.61},{"productName":"Motorin UltraForce","amount":91.30}]}]'
PO = ('<tr class="price-row" data-disctrict-id="1" data-disctrict-name="ISTANBUL (AVRUPA)"><td>ISTANBUL (AVRUPA)</td>'
      '<td><span class="with-tax">72.70</span><span class="without-tax">60.59</span></td>'
      '<td><span class="with-tax">91.50</span><span class="without-tax">76.25</span></td></tr>'
      '<tr class="price-row" data-disctrict-name="ANKARA"><td><span class="with-tax">71.00</span></td><td><span class="with-tax">90.00</span></td></tr>')


class FuelTests(unittest.TestCase):
    def test_sayfalar_okunur(self):
        self.assertEqual(parse_opet(OPET), {"gasoline": 72.55, "diesel": 91.26})
        self.assertEqual(parse_po(PO), {"gasoline": 72.70, "diesel": 91.50})

    def test_iki_sirket_yakinsa_ortalama(self):
        q = {"gasoline": [{"name": "O", "url": "u", "value": 72.55}, {"name": "P", "url": "u", "value": 72.70}]}
        value, _, problem = decide_fuel(q)["gasoline"]
        self.assertEqual((value, problem), (72.62, None))

    def test_cok_farkliysa_alinmaz(self):
        q = {"gasoline": [{"name": "O", "url": "u", "value": 72.55}, {"name": "P", "url": "u", "value": 7.27 * 10 * 1.2}]}
        value, _, problem = decide_fuel(q)["gasoline"]
        self.assertIsNone(value)
        self.assertIn("çok farklı", problem)

    def test_tek_sirket_yetmez(self):
        value, _, problem = decide_fuel({"gasoline": [{"name": "O", "url": "u", "value": 72.55}]})["gasoline"]
        self.assertIsNone(value)


class EvdsTests(unittest.TestCase):
    """Uydurma endeks: her ay %2 artar (gerçek veri değildir)."""

    def index(self):
        idx, v = {}, 100.0
        for y in range(2024, 2028):
            for m in range(1, 13):
                idx[f"{y}-{m:02d}"] = v
                v *= 1.02
        return idx

    def test_evds_cevabi_okunur(self):
        body = '{"items":[{"Tarih":"2026-11","TP_FG_J0":"3500.12"},{"Tarih":"2026-12","TP_FG_J0":null}]}'
        self.assertEqual(evds.parse_index(body), {"2026-11": 3500.12})

    def test_12_aylik_ortalama_ve_6_aylik_degisim(self):
        idx = self.index()
        self.assertAlmostEqual(evds.avg12_change(idx, 2026, 11), round(1.02 ** 12 - 1, 4))
        self.assertAlmostEqual(evds.six_month_change(idx, 2026, 12), round(1.02 ** 6 - 1, 4))
        self.assertIsNone(evds.avg12_change({}, 2026, 11))

    def test_anahtar_yoksa_atlanir(self):
        found, status = collect_evds([2026, 2027], api_key="")
        self.assertEqual(found, [])

    def test_anahtarla_resmi_bulgu(self):
        idx = {k: v for k, v in self.index().items() if k <= "2026-11"}
        found, status = collect_evds([2026, 2027], api_key="test", index_fetcher=lambda a, b, k: idx)
        params = {(y, f.param, f.subkey) for y, f in found}
        self.assertIn((2026, "cpi_12m_average_change", "2026-11"), params)
        self.assertNotIn((2026, "cpi_12m_average_change", "2026-12"), params)   # henüz yok
        self.assertIn((2026, "ssk_bagkur_increase_rate_jul", None), params)
        self.assertTrue(all(f.official for _, f in found))


if __name__ == "__main__":
    unittest.main()


class EnflasyonTablosuTest(unittest.TestCase):
    HTML = ("<tr><td>01-2026</td><td>30.65</td><td>4.84</td></tr>"
            "<tr><td>12-2025</td><td>30.89</td><td>0.89</td></tr>"
            "<tr><td>12-2013</td><td>7.4</td><td>0.46</td></tr>")

    def test_tablo_okunur(self):
        import cpi_table
        rows = cpi_table.parse_table(self.HTML)
        self.assertEqual(rows["2025-12"], 0.3089)
        self.assertEqual(rows["2013-12"], 0.074)
        self.assertEqual(rows["2026-01"], 0.3065)

    def test_yeni_yil_eklenir_kayitli_deger_degistirilmez(self):
        import cpi_table
        import datetime as dt
        data = {"annual_december": {"2013": 0.074, "2025": 0.30}}
        changed, updated, conflicts = cpi_table.apply_table(data, cpi_table.parse_table(self.HTML), dt.date(2026, 2, 5))
        self.assertTrue(changed)
        self.assertEqual(data["annual_december"]["2025"], 0.30)   # çelişen değer değişmedi
        self.assertEqual(len(conflicts), 1)
        self.assertEqual(data["latest"], {"month": "2026-01", "annual": 0.3065})

    def test_bos_sayfa_hicbir_sey_degistirmez(self):
        import cpi_table
        import datetime as dt
        data = {"annual_december": {"2025": 0.3089}}
        self.assertEqual(cpi_table.apply_table(data, {}, dt.date(2026, 2, 5))[0], False)
