// Maaş hesaplama testleri.
// ctx.fixture = test parametreleri (gerçek değil), ctx.realData = data/parameters.json içeriği
import { assert, assertEqual, assertClose, assertThrows, skip } from './harness.js';
import { cumulativeTax, bracketIndexFor, validateBrackets } from '../src/js/calc/tax.js';
import { calculateSalaryYear, MissingParameterError, REQUIRED_EMPLOYEE } from '../src/js/calc/salary.js';
import { validateParameterFile, getSection } from '../src/js/params.js';

const GOLDEN_2026 = { gross: 33030, net: 28075.5 }; // kullanıcının verdiği değer

export default function register(test, ctx) {
  const P = ctx.fixture;

  test('Kümülatif vergi dilimler arasında doğru bölünür', () => {
    const b = P.income_tax_brackets_wage;
    assertClose(cumulativeTax(50000, b), 5000);
    assertClose(cumulativeTax(150000, b), 10000 + 10000);
    assertClose(cumulativeTax(400000, b), 10000 + 40000 + 30000);
    assertEqual(bracketIndexFor(100000, b), 0);
    assertEqual(bracketIndexFor(100000.01, b), 1);
    assertEqual(bracketIndexFor(1e9, b), 2);
  });

  test('Hatalı dilim listesi yakalanır', () => {
    assert(validateBrackets([]) !== null);
    assert(validateBrackets([{ up_to: 100, rate: 0.1 }]) !== null, 'son dilim null olmalı');
    assert(validateBrackets([{ up_to: 100, rate: 0.1 }, { up_to: 50, rate: 0.2 }, { up_to: null, rate: 0.3 }]) !== null);
    assertEqual(validateBrackets(P.income_tax_brackets_wage), null);
  });

  test('GOLDEN: 2026 asgari ücret brüt 33.030 → net 28.075,50 (12 ayın hepsi)', () => {
    const r = calculateSalaryYear(P, { basis: 'gross', amounts: GOLDEN_2026.gross });
    for (const m of r.months) {
      assertClose(m.net, GOLDEN_2026.net, 0.001, `Ay ${m.month}:`);
      assertEqual(m.incomeTax, 0, `Ay ${m.month} gelir vergisi:`);
      assertEqual(m.stampTax, 0, `Ay ${m.month} damga vergisi:`);
    }
    assertClose(r.totals.net, GOLDEN_2026.net * 12, 0.001);
  });

  test('GOLDEN tersi: net 28.075,50 → brüt 33.030', () => {
    const r = calculateSalaryYear(P, { basis: 'net', amounts: GOLDEN_2026.net });
    for (const m of r.months) assertClose(m.gross, GOLDEN_2026.gross, 0.001, `Ay ${m.month}:`);
  });

  test('Asgari ücret üstü maaşta istisna, hesaplanan vergiden düşülür', () => {
    const r = calculateSalaryYear(P, { basis: 'gross', amounts: 60000 });
    const m = r.months[0];
    assert(m.incomeTaxCalculated > m.incomeTaxExemption, 'hesaplanan vergi istisnadan büyük olmalı');
    assertClose(m.incomeTax, m.incomeTaxCalculated - m.incomeTaxExemption, 0.001);
    assertClose(m.stampTax, 60000 * 0.01 - 33030 * 0.01, 0.001);
  });

  test('Kümülatif matrah aylar ilerledikçe üst dilime geçer', () => {
    const r = calculateSalaryYear(P, { basis: 'gross', amounts: 60000 });
    assertEqual(r.months[0].bracketIndex, 0);
    assert(r.months[11].bracketIndex > 0, 'Aralık ayında üst dilimde olmalı');
    assert(r.months[11].net < r.months[0].net, 'Üst dilimde net maaş düşmeli');
  });

  test('SGK kesintisi tavan üzerinden hesaplanır', () => {
    const r = calculateSalaryYear(P, { basis: 'gross', amounts: 150000 });
    assertEqual(r.months[0].sgkBase, 100000);
    assertClose(r.months[0].sgkEmployee, 14000, 0.001);
  });

  test('Netten brüte: her ay hedef nete kuruş hassasiyetinde ulaşılır', () => {
    const r = calculateSalaryYear(P, { basis: 'net', amounts: 80000 });
    for (const m of r.months) assertClose(m.net, 80000, 0.01, `Ay ${m.month}:`);
    assert(r.months[11].gross > r.months[0].gross, 'Üst dilimde aynı net için daha fazla brüt gerekir');
  });

  test('İşveren maliyeti: teşvikli ve teşviksiz', () => {
    const a = calculateSalaryYear(P, { basis: 'gross', amounts: 50000 }).months[0];
    assertClose(a.employerCost, 50000 + 50000 * 0.20 + 50000 * 0.02, 0.001);
    const b = calculateSalaryYear(P, { basis: 'gross', amounts: 50000, applyIncentive: true }).months[0];
    assertClose(b.employerCost, 50000 + 50000 * 0.15 + 50000 * 0.02, 0.001);
  });

  test('İşveren parametreleri eksikse işçi hesabı yine çalışır', () => {
    const p = { ...P, sgk_employer_rate: null };
    const r = calculateSalaryYear(p, { basis: 'gross', amounts: 50000 });
    assertEqual(r.months[0].employerCost, null);
    assert(r.employerMissing.includes('sgk_employer_rate'));
  });

  test('Eksik zorunlu parametre açık bir hatayla durur', () => {
    const e = assertThrows(() => calculateSalaryYear({ ...P, stamp_tax_rate: null }, { basis: 'gross', amounts: 1 }), MissingParameterError);
    assert(e.keys.includes('stamp_tax_rate'));
  });

  test('Geçersiz tutar reddedilir', () => {
    assertThrows(() => calculateSalaryYear(P, { basis: 'gross', amounts: -5 }));
    assertThrows(() => calculateSalaryYear(P, { basis: 'gross', amounts: [1, 2] }));
  });

  test('data/parameters.json yapısı geçerli', () => {
    const errors = validateParameterFile(ctx.realData);
    assertEqual(errors.length, 0, errors.join(' | '));
  });

  test('GOLDEN (gerçek dosya): 2026 değerleriyle 33.030 → 28.075,50', () => {
    const s = getSection(ctx.realData, '2026', 'salary');
    const pending = REQUIRED_EMPLOYEE.filter((k) => s.unverified.includes(k) && !s.announced.includes(k));
    if (pending.length) skip('2026 maaş parametreleri henüz doğrulanmadı: ' + pending.join(', '));
    const r = calculateSalaryYear(s.values, { basis: 'gross', amounts: GOLDEN_2026.gross });
    for (const m of r.months) assertClose(m.net, GOLDEN_2026.net, 0.001, `Ay ${m.month}:`);
  });
}
