// Kira, ev, kurye ve emekli hesaplarının testleri.
// Buradaki oranlar YALNIZCA TEST İÇİNDİR, gerçek değildir (gerçekler data/parameters.json'da).
import { assert, assertEqual, assertClose, assertThrows } from './harness.js';
import { rentRateFor, calculateRent, mergeMonths } from '../src/js/calc/rent.js';
import { calculateProperty } from '../src/js/calc/property.js';
import { calculateCourier } from '../src/js/calc/courier.js';
import { calculatePension } from '../src/js/calc/retiree.js';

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
