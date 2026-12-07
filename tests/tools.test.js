// Kira, ev, kurye ve emekli hesaplarının testleri.
// Buradaki oranlar YALNIZCA TEST İÇİNDİR, gerçek değildir (gerçekler data/parameters.json'da).
import { assert, assertEqual, assertClose, assertThrows } from './harness.js';
import { rentRateFor, calculateRent, mergeMonths, releaseDay } from '../src/js/calc/rent.js';
import { calculateProperty } from '../src/js/calc/property.js';
import { calculateCourier } from '../src/js/calc/courier.js';
import { calculatePension } from '../src/js/calc/retiree.js';
import { calculateLoan, calculateDeposit, withholdingKeyFor, calculateVat, discount, changeRate, percentOf,
  calculateInflation, calculateFuel, calculateCardMinimum, cardMinimumRate } from '../src/js/calc/finance.js';
import { calculateUnemployment, unemploymentDays, calculateNotice, calculateOvertime, calculateAge, leaveDays,
  calculateLeave, calculateSickPay } from '../src/js/calc/work.js';
import { calculateSeverance, serviceLength, noticeWeeks, ceilingKeyFor } from '../src/js/calc/severance.js';

const FAKE_PROPERTY = {
  title_deed_fee_rate_buyer: 0.01, title_deed_fee_rate_seller: 0.03,
  agent_commission_cap_total_rate: 0.05, agent_commission_buyer_share: 0.6, agent_commission_vat_rate: 0.1,
};
const FAKE_RETIREE = {
  ssk_bagkur_increase_rate_jan: 0.1, ssk_bagkur_increase_rate_jul: 0.2,
  civil_servant_retiree_increase_rate_jan: 0.05, civil_servant_retiree_increase_rate_jul: null,
  minimum_pension_monthly: 1000, holiday_bonus_amount: 50,
};

export default function register(test, ctx) {
  test('Kira: yenileme ayı bir önceki ayın verisini kullanır (yıl dönümü dahil)', () => {
    const t = { '2026-10': 0.3, '2026-12': 0.25 };
    assertEqual(rentRateFor(t, 2026, 11).key, '2026-10');
    assertEqual(rentRateFor(t, 2026, 11).rate, 0.3);
    assertEqual(rentRateFor(t, 2027, 1).key, '2026-12');
    assertEqual(rentRateFor(t, 2027, 2).rate, null);
    assertEqual(releaseDay(2027, 1), 4); // 3 Ocak 2027 pazar
    assertEqual(releaseDay(2026, 12), 3);
  });

  test('Kira: yeni kira ve üst sınır aşımı', () => {
    const r = calculateRent(10000, 0.3);
    assertEqual(r.increase, 3000); assertEqual(r.newRent, 13000); assertEqual(r.overCap, false);
    assert(calculateRent(10000, 0.3, 0.35).overCap, 'üst sınır aşımı yakalanmalı');
    assertThrows(() => calculateRent(10000, null));
  });

  test('Kira: gerçek dosyadaki aylar birleşir ve oranlar makul aralıkta', () => {
    const m = mergeMonths(ctx.realData);
    for (const [k, v] of Object.entries(m)) {
      assert(/^\d{4}-\d{2}$/.test(k), 'anahtar biçimi ' + k);
      assert(v.rate > 0 && v.rate < 2, `${k} oranı mantık dışı: ${v.rate}`);
    }
  });

  test('Ev: tapu harcı, komisyon payı ve KDV ayrı ayrı', () => {
    const r = calculateProperty(FAKE_PROPERTY, { price: 1000000 });
    assertEqual(r.commissionTotal, 50000);
    assertEqual(r.buyer.deedFee, 10000); assertEqual(r.buyer.commission, 30000); assertEqual(r.buyer.vat, 3000);
    assertEqual(r.seller.deedFee, 30000); assertEqual(r.seller.commission, 20000); assertEqual(r.seller.vat, 2000);
    assertEqual(r.buyer.total, 43000); assertEqual(r.seller.total, 52000); assertEqual(r.sellerNet, 948000);
  });

  test('Ev: emlakçısız satış ve üst sınır üstü oran uyarısı', () => {
    const r = calculateProperty(FAKE_PROPERTY, { price: 1000000, useAgent: false, revolvingFee: 500 });
    assertEqual(r.commissionTotal, 0); assertEqual(r.buyer.total, 10500);
    assert(calculateProperty(FAKE_PROPERTY, { price: 1000000, commissionRate: 0.06 }).overCap);
    assertThrows(() => calculateProperty({}, { price: 1 }));
  });

  test('Kurye: brütten komisyon, vergi, yakıt, gider ve prim düşülür', () => {
    const r = calculateCourier({ packages: 100, perPackage: 50, km: 1000, perKm: 1, tips: 0, commissionRate: 0.1,
      consumption: 3, fuelPrice: 10, maintenance: 200, bagkur: 300, taxRate: 0.02 });
    assertEqual(r.gross, 6000); assertEqual(r.commission, 600); assertClose(r.tax, 108, 0.001);
    assertEqual(r.fuelLitres, 30); assertEqual(r.fuel, 300);
    assertClose(r.net, 6000 - 600 - 108 - 300 - 200 - 300, 0.001);
    assertThrows(() => calculateCourier({ packages: 0, km: 0 }));
  });

  test('Kurye: çoklu sipariş (1. 120, 2. 50, 3. 40) ve saatlik kazanç', () => {
    const r = calculateCourier({ packages: 100, perPackage: 120, packages2: 20, perPackage2: 50, packages3: 10, perPackage3: 40, hours: 200 });
    assertEqual(r.tiers.first.count, 70); assertEqual(r.tiers.third.amount, 400); assertEqual(r.packageIncome, 70 * 120 + 20 * 50 + 10 * 40);
    assertEqual(r.net, 9800); assertEqual(r.perHour, 49); assertEqual(r.grossPerHour, 49);
    // 3. paket fiyatı boşsa 2. paket fiyatı kullanılır; 2. de boşsa ilk paket fiyatı
    assertEqual(calculateCourier({ packages: 10, perPackage: 100, packages2: 2, perPackage2: 50, packages3: 3 }).packageIncome, 500 + 100 + 150);
    assertEqual(calculateCourier({ packages: 10, perPackage: 100, packages2: 2 }).packageIncome, 1000);
    assertEqual(calculateCourier({ packages: 10, perPackage: 100 }).perHour, null);
    assertThrows(() => calculateCourier({ packages: 10, perPackage: 100, packages2: 8, packages3: 5 }));
  });

  test('Kıdem: hizmet süresi, tavan, damga vergisi ve ihbar', () => {
    assertEqual(serviceLength('2022-03-15', '2024-06-14').years, 2);
    assertEqual(serviceLength('2022-03-15', '2024-06-14').months, 3);
    assertEqual(serviceLength('2022-03-15', '2024-06-14').days, 0);
    const a = calculateSeverance({ start: '2020-01-01', end: '2024-12-31', grossWage: 25000, extras: 5000,
      ceiling: 50000, stampRate: 0.00759, notice: true, noticeTaxRate: 0.15 });
    assertEqual(a.service.years, 5); assertEqual(a.base, 30000); assertEqual(a.severance.gross, 150000);
    assertClose(a.severance.stamp, 1138.5, 0.001); assertEqual(a.notice.weeks, 8); assertEqual(a.notice.gross, 56000);
    assertClose(a.notice.net, 56000 - 425.04 - 8400, 0.001);
    const b = calculateSeverance({ start: '2020-01-01', end: '2021-12-31', grossWage: 100000, ceiling: 50000, stampRate: 0 });
    assert(b.capped); assertEqual(b.severance.gross, 100000); assertEqual(b.notice, null);
    const c = calculateSeverance({ start: '2024-01-01', end: '2024-06-30', grossWage: 30000, ceiling: 50000, stampRate: 0, notice: true });
    assertEqual(c.eligible, false); assertEqual(c.severance.gross, 0); assertEqual(c.notice.weeks, 4);
    assertEqual(noticeWeeks(100), 2); assertEqual(noticeWeeks(800), 6);
    assertEqual(ceilingKeyFor('2027-06-30'), 'severance_ceiling_jan'); assertEqual(ceilingKeyFor('2027-07-01'), 'severance_ceiling_jul');
    assertThrows(() => calculateSeverance({ start: '2024-01-01', end: '2025-06-30', grossWage: 1, ceiling: null, stampRate: 0 }));
    assertThrows(() => calculateSeverance({ start: '2025-01-01', end: '2024-06-30', grossWage: 1, ceiling: 1, stampRate: 0 }));
  });

  test('Kıdem: gerçek veride tavanlar kaynaklı', () => {
    const s = ctx.realData.years['2026'] && ctx.realData.years['2026'].severance;
    if (!s) return;
    for (const k of ['severance_ceiling_jan', 'severance_ceiling_jul']) {
      const e = s[k];
      if (e.status === 'verified' || e.status === 'announced') { assert(e.value > 10000); assert(e.sources.length >= 2); }
    }
  });

  test('Kredi: eşit taksit, KKDF ve BSMV faize eklenir', () => {
    const a = calculateLoan({ principal: 12000, monthlyRate: 0, months: 12 });
    assertEqual(a.payment, 1000); assertEqual(a.total, 12000);
    // 100.000 TL, aylık %3, 12 ay, vergisiz: taksit = 100000 × 0,03 / (1 − 1,03^−12) = 10.046,21
    const b = calculateLoan({ principal: 100000, monthlyRate: 0.03, months: 12 });
    assertClose(b.payment, 10046.21, 0.01); assertClose(b.total, 120554.48, 0.05);
    const c = calculateLoan({ principal: 100000, monthlyRate: 0.03, months: 12, kkdf: 0.15, bsmv: 0.15 });
    assertClose(c.payment, 100000 * 0.039 / (1 - Math.pow(1.039, -12)), 0.01);
    assertClose(c.kkdf, c.interest * 0.15, 0.05); assertEqual(c.schedule[11].balance, 0);
    assertClose(c.schedule.reduce((s, x) => s + x.principal, 0), 100000, 0.05);
    assertThrows(() => calculateLoan({ principal: 1000, monthlyRate: 0.03, months: 0 }));
  });

  test('Mevduat: brüt faiz, vadeye göre stopaj ve net getiri', () => {
    const r = calculateDeposit({ principal: 100000, annualRate: 0.45, days: 32, withholding: 0.175 });
    assertClose(r.gross, 3945.21, 0.001); assertClose(r.tax, 690.41, 0.001); assertClose(r.net, 3254.80, 0.001);
    assertEqual(withholdingKeyFor(32), 'deposit_withholding_upto_6m');
    assertEqual(withholdingKeyFor(182), 'deposit_withholding_upto_6m');
    assertEqual(withholdingKeyFor(270), 'deposit_withholding_upto_1y');
    assertEqual(withholdingKeyFor(400), 'deposit_withholding_over_1y');
  });

  test('KDV, yüzde ve indirim', () => {
    const a = calculateVat({ amount: 1200, rate: 0.2, included: true });
    assertEqual(a.base, 1000); assertEqual(a.vat, 200);
    const b = calculateVat({ amount: 1000, rate: 0.1, included: false });
    assertEqual(b.total, 1100);
    assertEqual(discount(250, 20).price, 200); assertEqual(percentOf(80, 15), 12);
    assertClose(changeRate(80, 100), 0.25, 1e-12); assertThrows(() => discount(100, 120));
  });

  test('Enflasyon: yıl sonu oranları zincirlenir; gerçek veri resmî tabloyla aynı', () => {
    const s = { 2021: 0.1, 2022: 0.2 };
    const r = calculateInflation(s, { amount: 100, fromYear: 2020, toYear: 2022 });
    assertClose(r.value, 132, 1e-9); assertClose(r.lostPower, 1 - 1 / 1.32, 1e-12);
    assertThrows(() => calculateInflation(s, { amount: 100, fromYear: 2019, toYear: 2022 }));
    if (ctx.inflation) {
      const d = ctx.inflation.annual_december;
      assertEqual(d['2022'], 0.6427); assertEqual(d['2023'], 0.6477); assertEqual(d['2024'], 0.4438); assertEqual(d['2025'], 0.3089);
    }
  });

  test('Yakıt maliyeti', () => {
    const r = calculateFuel({ km: 450, consumption: 6, price: 50, people: 3 });
    assertEqual(r.litres, 27); assertEqual(r.cost, 1350); assertEqual(r.perPerson, 450); assertEqual(r.roundTrip, 2700);
  });

  test('İşsizlik ödeneği: %40, asgari ücretin %80 tavanı ve süre', () => {
    // 2026 kaynaklarındaki rakamlar: tavan 26.424 TL, damga 200,56, en düşük 13.212 TL
    const hi = calculateUnemployment({ avgGross: 100000, minWageGross: 33030, stampRate: 0.00759, premiumDays: 1100 });
    assertEqual(hi.gross, 26424); assert(hi.capped); assertEqual(hi.days, 300); assertClose(hi.net, 26223.44, 0.011);
    const lo = calculateUnemployment({ avgGross: 33030, minWageGross: 33030, stampRate: 0.00759, premiumDays: 600 });
    assertEqual(lo.gross, 13212); assertEqual(lo.days, 180);
    assertEqual(unemploymentDays(599), 0); assertEqual(unemploymentDays(900), 240);
  });

  test('İhbar: süreye göre hafta ve vergiler', () => {
    const r = calculateNotice({ start: '2024-01-01', end: '2024-12-31', grossWage: 30000, taxRate: 0.15, stampRate: 0.00759 });
    assertEqual(r.weeks, 4); assertEqual(r.gross, 28000); assertEqual(r.tax, 4200); assertClose(r.stamp, 212.52, 0.001);
  });

  test('Fazla mesai: 225 saat, %50, %25 ve bayram günü', () => {
    const r = calculateOvertime({ grossWage: 45000, hours50: 10, hours25: 4, holidayDays: 1 });
    assertEqual(r.hourly, 200); assertEqual(r.overtime, 3000); assertEqual(r.extended, 1000); assertEqual(r.holiday, 1500);
    assertEqual(r.gross, 5500);
    const n = calculateOvertime({ grossWage: 45000, hours50: 10, sgkRate: 0.14, unemploymentRate: 0.01, taxRate: 0.15, stampRate: 0.00759 });
    assertEqual(n.sgk, 450); assertEqual(n.tax, 382.5); assertClose(n.net, 3000 - 450 - 382.5 - 22.77, 0.001);
  });

  test('Yaş ve yıllık izin', () => {
    const a = calculateAge('1990-05-20', '2026-12-04');
    assertEqual(a.years, 36); assertEqual(a.months, 6); assertEqual(a.days, 14);
    assertEqual(calculateAge('2000-02-29', '2026-02-27').nextBirthdayDays, 1);
    assertEqual(leaveDays(0, 30), 0); assertEqual(leaveDays(1, 30), 14); assertEqual(leaveDays(5, 30), 14);
    assertEqual(leaveDays(6, 30), 20); assertEqual(leaveDays(14, 30), 20); assertEqual(leaveDays(15, 30), 26);
    assertEqual(leaveDays(2, 17), 20); assertEqual(leaveDays(2, 52), 20); assertEqual(leaveDays(2, 30, true), 18);
    assertEqual(calculateLeave({ start: '2020-03-01', ref: '2026-12-04' }).days, 20);
  });

  test('Gerçek veri: stopaj, KKDF ve BSMV kaynaklı', () => {
    const y = ctx.realData.years['2026'];
    assertEqual(y.savings.deposit_withholding_upto_6m.value, 0.175);
    assertEqual(y.loans.loan_bsmv_consumer_rate.value, 0.15);
    for (const sec of ['savings', 'loans']) for (const e of Object.values(y[sec])) assert(e.sources.length >= 3);
  });

  test('Rapor parası: hastalık, yatarak, iş kazası, doğum ve 180 gün sınırı', () => {
    const base = { earnings: 400000, premiumDays: 360, minWageGross: 33030, ceilingMonthly: 297270 };
    const a = calculateSickPay({ ...base, type: 'hastalik', reportDays: 10 });
    assertClose(a.daily, 1111.11); assertEqual(a.dailyPay, 740.74); assertEqual(a.paidDays, 8); assertEqual(a.total, 5925.92);
    assertEqual(calculateSickPay({ ...base, type: 'hastalik', reportDays: 2 }).total, 0);
    assertEqual(calculateSickPay({ ...base, type: 'hastalik', reportDays: 10, inpatient: true }).dailyPay, 555.56);
    const k = calculateSickPay({ ...base, type: 'is_kazasi', reportDays: 1, premiumDays: 30 });
    assertEqual(k.eligible, true); assertEqual(k.paidDays, 1);
    assertEqual(calculateSickPay({ ...base, type: 'hastalik', reportDays: 10, premiumDays: 80 }).eligible, false);
    const d = calculateSickPay({ ...base, type: 'analik' });
    assertEqual(d.paidDays, 168); assertEqual(d.ratio, 2 / 3);
    assertEqual(calculateSickPay({ ...base, type: 'analik', multiple: true }).paidDays, 182);
    const lim = calculateSickPay({ ...base, type: 'hastalik', reportDays: 5, earnings: 600000, premiumDays: 150 });
    assertEqual(lim.limited, true); assertEqual(lim.daily, 2202);
    assertEqual(calculateSickPay({ ...base, type: 'is_kazasi', reportDays: 5, earnings: 600000, premiumDays: 150 }).daily, 4000);
    assertEqual(calculateSickPay({ ...base, type: 'hastalik', reportDays: 5, earnings: 100000 }).daily, 1101);
    assertEqual(calculateSickPay({ ...base, type: 'hastalik', reportDays: 5, earnings: 5000000 }).daily, 9909);
  });

  test('Kredi kartı asgari ödeme: limit kademeleri', () => {
    const tiers = [{ upTo: 100000, rate: 0.2 }, { upTo: 200000, rate: 0.3 }, { upTo: null, rate: 0.4 }];
    assertEqual(cardMinimumRate(100000, tiers), 0.2); assertEqual(cardMinimumRate(100001, tiers), 0.3);
    assertEqual(cardMinimumRate(200000, tiers), 0.3); assertEqual(cardMinimumRate(200001, tiers), 0.4);
    const r = calculateCardMinimum({ limit: 150000, debt: 30000, tiers });
    assertEqual(r.minimum, 9000); assertEqual(r.remaining, 21000);
    assertThrows(() => calculateCardMinimum({ limit: 0, debt: 100, tiers }));
    const c = ctx.realData.years['2026'].cards;
    assertEqual(c.card_min_rate_low.value, 0.2); assertEqual(c.card_min_rate_mid.value, 0.3); assertEqual(c.card_min_rate_high.value, 0.4);
    assertEqual(c.card_min_limit_low.value, 100000); assertEqual(c.card_min_limit_mid.value, 200000);
    for (const e of Object.values(c)) assert(e.sources.length >= 3);
  });

  test('Emekli: zam, en düşük aylık ve açıklanmamış dönem', () => {
    const a = calculatePension(FAKE_RETIREE, { type: 'ssk', period: 'jan', current: 2000 });
    assertEqual(a.newPension, 2200); assertEqual(a.minimumApplied, false); assertEqual(a.bonus, 50);
    const b = calculatePension(FAKE_RETIREE, { type: 'ssk', period: 'jul', current: 500 });
    assertEqual(b.raised, 600); assertEqual(b.newPension, 1000); assert(b.minimumApplied);
    const c = calculatePension(FAKE_RETIREE, { type: 'memur', period: 'jan', current: 500 });
    assertEqual(c.newPension, 525); // memurda en düşük aylık uygulanmaz
    assertThrows(() => calculatePension(FAKE_RETIREE, { type: 'memur', period: 'jul', current: 500 }));
  });
}
