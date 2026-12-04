// Kıdem ve ihbar tazminatı. Oran içermez: tavan ve damga vergisi oranı parametrelerden gelir.
import { round2 } from './tax.js';

const DAY = 86400000;
const parse = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** İki tarih arası hizmet süresi (çıkış günü dahil): tam yıl, ay ve gün. */
export function serviceLength(startIso, endIso) {
  const s = parse(startIso);
  const e = new Date(parse(endIso).getTime() + DAY); // çıkış günü de çalışılmış sayılır
  if (!(e > s)) throw new Error('Çıkış tarihi işe giriş tarihinden sonra olmalı.');
  let y = e.getUTCFullYear() - s.getUTCFullYear();
  let m = e.getUTCMonth() - s.getUTCMonth();
  let d = e.getUTCDate() - s.getUTCDate();
  if (d < 0) {
    m -= 1;
    d += new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), 0)).getUTCDate();
  }
  if (m < 0) { y -= 1; m += 12; }
  return { years: y, months: m, days: d, totalDays: Math.round((e - s) / DAY) };
}

/** İş Kanunu 17. madde: hizmet süresine göre ihbar süresi (hafta). */
export function noticeWeeks(totalDays) {
  if (totalDays < 182) return 2;     // 6 aydan az
  if (totalDays < 547) return 4;     // 6 ay - 1,5 yıl
  if (totalDays < 1095) return 6;    // 1,5 - 3 yıl
  return 8;                          // 3 yıldan fazla
}

/** Çıkış tarihine göre uygulanacak tavan anahtarı: Ocak-Haziran → jan, Temmuz-Aralık → jul. */
export function ceilingKeyFor(endIso) {
  const m = Number(String(endIso).split('-')[1]);
  return m <= 6 ? 'severance_ceiling_jan' : 'severance_ceiling_jul';
}

/**
 * @param {object} i {
 *   start, end: 'YYYY-MM-DD' işe giriş ve çıkış,
 *   grossWage: son aylık brüt ücret, extras: aylık düzenli yan ödemeler (yemek, yol, ikramiye payı...),
 *   ceiling: dönemin kıdem tazminatı tavanı, stampRate: damga vergisi oranı,
 *   notice: ihbar tazminatı da hesaplansın mı, noticeTaxRate: ihbara uygulanacak gelir vergisi oranı (0-1)
 * }
 */
export function calculateSeverance(i) {
  if (!(i.grossWage > 0)) throw new Error('Brüt ücret sıfırdan büyük olmalı.');
  if (!(i.ceiling > 0)) throw new Error('Bu tarih için kıdem tazminatı tavanı henüz açıklanmadı.');
  const extras = i.extras > 0 ? i.extras : 0;
  const service = serviceLength(i.start, i.end);
  const base = round2(i.grossWage + extras);           // giydirilmiş brüt ücret
  const cappedBase = Math.min(base, i.ceiling);
  const severanceGross = round2(cappedBase * service.years + cappedBase * service.months / 12 + cappedBase * service.days / 365);
  const eligible = service.totalDays >= 365;
  const sevGross = eligible ? severanceGross : 0;
  const sevStamp = round2(sevGross * i.stampRate);
  const out = {
    service, base, cappedBase, capped: base > i.ceiling, eligible,
    severance: { gross: sevGross, stamp: sevStamp, net: round2(sevGross - sevStamp) },
    notice: null,
  };
  if (i.notice) {
    const weeks = noticeWeeks(service.totalDays);
    const gross = round2(base / 30 * weeks * 7);
    const stamp = round2(gross * i.stampRate);
    const tax = round2(gross * (i.noticeTaxRate || 0));
    out.notice = { weeks, gross, stamp, tax, net: round2(gross - stamp - tax) };
  }
  out.totalNet = round2(out.severance.net + (out.notice ? out.notice.net : 0));
  return out;
}
