// Maaş hesaplama mantığı: brütten nete, netten brüte, işveren maliyeti.
// Bu dosya HİÇBİR oran içermez. Tüm oranlar dışarıdan (parameters.json) gelir.
import { round2, cumulativeTax, bracketIndexFor, validateBrackets } from './tax.js';

export const REQUIRED_EMPLOYEE = [
  'minimum_wage_gross_monthly',
  'sgk_employee_rate',
  'unemployment_employee_rate',
  'sgk_ceiling_monthly',
  'stamp_tax_rate',
  'income_tax_brackets_wage',
];
export const REQUIRED_EMPLOYER = [
  'sgk_employer_rate',
  'sgk_employer_incentive_rate',
  'unemployment_employer_rate',
];

export class MissingParameterError extends Error {
  constructor(keys) {
    super('Eksik parametre: ' + keys.join(', '));
    this.name = 'MissingParameterError';
    this.keys = keys;
  }
}

function missingKeys(p, keys) {
  return keys.filter((k) => p[k] === null || p[k] === undefined);
}

/** Bir ayın hesabı. state = yıl başından bu yana biriken matrahlar. */
function computeMonth(p, gross, state, opts) {
  const ceiling = p.sgk_ceiling_monthly;
  const brackets = p.income_tax_brackets_wage;
  const mw = p.minimum_wage_gross_monthly;

  // 1) SGK ve işsizlik kesintileri (üst sınıra kadar olan kısım üzerinden)
  const sgkBase = Math.min(gross, ceiling);
  const sgkEmployee = round2(sgkBase * p.sgk_employee_rate);
  const unemploymentEmployee = round2(sgkBase * p.unemployment_employee_rate);

  // 2) Gelir vergisi matrahı ve kümülatif vergi
  const taxBase = round2(gross - sgkEmployee - unemploymentEmployee);
  const cumBase = state.cumBase + taxBase;
  const incomeTaxCalculated = round2(cumulativeTax(cumBase, brackets) - cumulativeTax(state.cumBase, brackets));

  // 3) Asgari ücret istisnası: asgari ücretin vergisi kadar vergi alınmaz
  const mwSgkBase = Math.min(mw, ceiling);
  const mwTaxBase = round2(mw - round2(mwSgkBase * p.sgk_employee_rate) - round2(mwSgkBase * p.unemployment_employee_rate));
  const cumMwBase = state.cumMwBase + mwTaxBase;
  const mwIncomeTax = round2(cumulativeTax(cumMwBase, brackets) - cumulativeTax(state.cumMwBase, brackets));
  const incomeTaxExemption = Math.min(incomeTaxCalculated, mwIncomeTax);
  const incomeTax = round2(incomeTaxCalculated - incomeTaxExemption);

  // 4) Damga vergisi ve asgari ücret istisnası
  const stampCalculated = round2(gross * p.stamp_tax_rate);
  const stampExemption = Math.min(stampCalculated, round2(mw * p.stamp_tax_rate));
  const stampTax = round2(stampCalculated - stampExemption);

  const net = round2(gross - sgkEmployee - unemploymentEmployee - incomeTax - stampTax);

  // 5) İşveren maliyeti (parametreler eksikse null)
  let sgkEmployer = null;
  let unemploymentEmployer = null;
  let employerCost = null;
  if (opts.employerAvailable) {
    const rate = p.sgk_employer_rate - (opts.applyIncentive ? p.sgk_employer_incentive_rate : 0);
    sgkEmployer = round2(sgkBase * rate);
    unemploymentEmployer = round2(sgkBase * p.unemployment_employer_rate);
    employerCost = round2(gross + sgkEmployer + unemploymentEmployer);
  }

  return {
    row: {
      gross: round2(gross),
      sgkBase: round2(sgkBase),
      sgkEmployee,
      unemploymentEmployee,
      taxBase,
      cumulativeTaxBase: round2(cumBase),
      bracketIndex: bracketIndexFor(cumBase, brackets),
      bracketRate: brackets[bracketIndexFor(cumBase, brackets)].rate,
      incomeTaxCalculated,
      incomeTaxExemption: round2(incomeTaxExemption),
      incomeTax,
      stampCalculated,
      stampExemption: round2(stampExemption),
      stampTax,
      net,
      sgkEmployer,
      unemploymentEmployer,
      employerCost,
    },
    next: { cumBase, cumMwBase },
  };
}

/** Net tutarı vermek için gereken brütü bulur (kuruş hassasiyetinde ikili arama). */
function solveGrossForNet(p, targetNet, state, opts) {
  const netOf = (kurus) => computeMonth(p, kurus / 100, state, opts).row.net;
  const target = round2(targetNet);
  let lo = Math.round(target * 100); // brüt, netten küçük olamaz
  let hi = lo * 2 + 100;
  while (netOf(hi) < target) hi *= 2;
  // net(lo) <= hedef < net(hi) olacak biçimde daralt; en küçük "net >= hedef" brütünü bul
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (netOf(mid) >= target) hi = mid;
    else lo = mid + 1;
  }
  // Bir kuruş altındaki brüt hedefe daha yakınsa onu seç
  const a = lo;
  const b = Math.max(0, lo - 1);
  return Math.abs(netOf(b) - target) < Math.abs(netOf(a) - target) ? b / 100 : a / 100;
}

/**
 * Bir yılın 12 aylık maaş tablosunu hesaplar.
 * @param {object} p      Düz parametre nesnesi: { anahtar: değer }
 * @param {object} input  { basis: 'gross' | 'net', amounts: sayı veya 12 sayılık dizi, applyIncentive: boolean }
 */
export function calculateSalaryYear(p, input) {
  const missing = missingKeys(p, REQUIRED_EMPLOYEE);
  if (missing.length) throw new MissingParameterError(missing);
  const bracketError = validateBrackets(p.income_tax_brackets_wage);
  if (bracketError) throw new Error('Gelir vergisi dilimleri hatalı: ' + bracketError);

  const amounts = Array.isArray(input.amounts) ? input.amounts : Array(12).fill(input.amounts);
  if (amounts.length !== 12 || amounts.some((a) => typeof a !== 'number' || !(a >= 0))) {
    throw new Error('12 ay için sıfır veya pozitif tutar gerekli.');
  }

  const employerMissing = missingKeys(p, REQUIRED_EMPLOYER);
  const opts = { employerAvailable: employerMissing.length === 0, applyIncentive: !!input.applyIncentive };

  let state = { cumBase: 0, cumMwBase: 0 };
  const months = [];
  for (let m = 0; m < 12; m++) {
    const gross = input.basis === 'net' ? solveGrossForNet(p, amounts[m], state, opts) : amounts[m];
    const { row, next } = computeMonth(p, gross, state, opts);
    months.push({ month: m + 1, ...row });
    state = next;
  }

  const sum = (k) => (months[0][k] === null ? null : round2(months.reduce((s, r) => s + r[k], 0)));
  const totals = {};
  for (const k of ['gross', 'sgkEmployee', 'unemploymentEmployee', 'taxBase', 'incomeTaxCalculated',
    'incomeTaxExemption', 'incomeTax', 'stampCalculated', 'stampExemption', 'stampTax', 'net',
    'sgkEmployer', 'unemploymentEmployer', 'employerCost']) {
    totals[k] = sum(k);
  }

  return { months, totals, employerMissing };
}
