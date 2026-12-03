// Emekli aylığı zammı. Oran içermez: zam oranları, en düşük aylık ve ikramiye parametrelerden gelir.
import { round2 } from './tax.js';

const RATE_KEY = {
  ssk: { jan: 'ssk_bagkur_increase_rate_jan', jul: 'ssk_bagkur_increase_rate_jul' },
  memur: { jan: 'civil_servant_retiree_increase_rate_jan', jul: 'civil_servant_retiree_increase_rate_jul' },
};

export function rateKey(type, period) {
  const k = RATE_KEY[type]?.[period];
  if (!k) throw new Error('Geçersiz emekli türü veya dönem.');
  return k;
}

/**
 * @param {object} p { anahtar: değer }
 * @param {object} i { type: 'ssk' | 'memur', period: 'jan' | 'jul', current: mevcut aylık }
 */
export function calculatePension(p, i) {
  const key = rateKey(i.type, i.period);
  const rate = p[key];
  if (typeof rate !== 'number') throw new Error('Bu dönemin zam oranı henüz açıklanmadı.');
  if (!(i.current > 0)) throw new Error('Mevcut aylık pozitif olmalı.');
  const raised = round2(i.current * (1 + rate));
  const min = i.type === 'ssk' && typeof p.minimum_pension_monthly === 'number' ? p.minimum_pension_monthly : null;
  const minimumApplied = min !== null && raised < min;
  const newPension = minimumApplied ? min : raised;
  return {
    rate, raised, newPension, minimumApplied, minimum: min,
    increase: round2(newPension - i.current),
    bonus: typeof p.holiday_bonus_amount === 'number' ? p.holiday_bonus_amount : null,
  };
}
