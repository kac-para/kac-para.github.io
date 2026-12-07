// Kira artışı. Oran içermez: aylık TÜFE 12 aylık ortalama değişimleri dışarıdan gelir.
import { round2 } from './tax.js';

/** "YYYY-MM" anahtarı. */
export function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Yenileme ayına uygulanacak oran: bir önceki ayın TÜFE verisi.
 * Ör. Kasım 2026'da yenilenen kira → 2026-10 (Ekim verisi).
 * @param {object} byMonth { "YYYY-MM": oran | null }
 */
export function rentRateFor(byMonth, year, month) {
  const d = new Date(Date.UTC(year, month - 2, 1));
  const key = monthKey(d.getUTCFullYear(), d.getUTCMonth() + 1);
  const rate = byMonth[key];
  return { key, rate: typeof rate === 'number' ? rate : null };
}

/** Mevcut kira ve oranla yeni kira. Kullanıcı daha düşük bir oranda anlaşabilir (customRate). */
export function calculateRent(current, maxRate, customRate = null) {
  if (!(current > 0)) throw new Error('Mevcut kira pozitif olmalı.');
  if (typeof maxRate !== 'number') throw new Error('Bu ay için oran henüz açıklanmadı.');
  const rate = customRate === null ? maxRate : customRate;
  if (!(rate >= 0)) throw new Error('Oran sıfır veya pozitif olmalı.');
  const increase = round2(current * rate);
  return { rate, maxRate, overCap: rate > maxRate, increase, newRent: round2(current + increase) };
}

/** Tüm yılların aylık tablolarını tek nesnede birleştirir. */
export function mergeMonths(data, section = 'rent', param = 'cpi_12m_average_change') {
  const out = {};
  for (const y of Object.keys(data.years || {})) {
    const e = data.years[y]?.[section]?.[param];
    if (e && e.value && typeof e.value === 'object') {
      for (const [k, v] of Object.entries(e.value)) {
        if (typeof v === 'number') out[k] = { rate: v, status: e.months?.[k]?.status || e.status, sources: e.months?.[k]?.sources || [] };
      }
    }
  }
  return out;
}

/** TÜİK'in o ay enflasyonu açıkladığı gün: ayın 3'ü, hafta sonuna gelirse ilk iş günü. */
export function releaseDay(year, month) {
  const wd = new Date(Date.UTC(year, month - 1, 3)).getUTCDay();
  return 3 + (wd === 6 ? 2 : wd === 0 ? 1 : 0);
}
