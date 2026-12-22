"""Rehber sayfaları: rakamlar parametrelerden doğru geliyor mu, boş yer tutucu kalıyor mu?"""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402
import guides  # noqa: E402


class GuideTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = build.load_json(ROOT / "data" / "parameters.json")
        cls.T = build.localize(build.flatten(build.load_json(ROOT / "i18n" / "tr.json")), "2027")

    def test_release_day(self):
        self.assertEqual(guides.release_day(2027, 1), 4)  # 3 Ocak 2027 pazar (TÜİK: 04.01.2027)
        self.assertEqual(guides.release_day(2027, 7), 5)  # cumartesi
        self.assertEqual(guides.release_day(2026, 12), 3)

    def test_no_placeholder_left(self):
        for kind in guides.GUIDES:
            out, modified = guides.render_guide(kind, self.data, "2027", self.T)
            self.assertIsNone(re.search(r"\{\w+\}", out), kind)
            if modified is not None:  # rakamı açıklanmamış yılda tarih yoktur
                self.assertRegex(modified, r"^\d{4}-\d\d-\d\d$")

    def test_loan(self):
        self.assertAlmostEqual(guides.loan(100000, 0.03, 12, 0), 10046.21, 2)
        # Ödeme planı sonunda borç sıfırlanır
        p, bal = guides.loan(100000, 0.03, 12, 0.3), 100000
        for _ in range(12):
            bal = bal * 1.039 - p
        self.assertAlmostEqual(bal, 0, 4)

    def test_severance_example(self):
        out, _ = guides.render_guide("kidemnasil", self.data, "2027", self.T)
        self.assertIn("168.721,46 TL", out)  # 150.000 + 16.666,67 + 2.054,79

    def test_future_value_not_used_early(self):
        mk = lambda v, d: {"salary": {"x": {"value": v, "status": "announced", "effective_date": d}}}
        data = {"years": {"2026": mk(1, "2026-01-01"), "9999": mk(2, "9999-01-01")}}
        self.assertEqual(guides.latest_entry(data, "salary", "x")[1]["value"], 1)

    def test_announced_texts(self):
        T = guides.page_texts("asgari", self.data, "2027", self.T)
        self.assertIn("36.521 TL", T["guide.asgari.title"])
        self.assertNotIn("ne zaman açıklanacak", str(T["guide.asgari.faq"]))
        self.assertIsNone(re.search(r"\{(?!site_name)\w+\}", str([T["guide.asgari.title"], T["guide.asgari.faq"]])))

    def test_amounts_tied_to_minimum_wage(self):
        a = guides.degisen_amounts(self.data, "2026")  # 2026'da uygulanan tutarlar
        for k, v in {"gss": 1981.80, "ask": 495.45, "dog": 352.32, "st30": 8422.65, "istege": 10899.90, "imax": 26223.44, "ceil": 297270}.items():
            self.assertAlmostEqual(a[k], v, 1, k)


if __name__ == "__main__":
    unittest.main()
