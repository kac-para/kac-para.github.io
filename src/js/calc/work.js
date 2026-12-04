// Çalışma hayatı: işsizlik ödeneği, ihbar tazminatı, fazla mesai, yıllık izin, yaş.
// Kanundaki sabit oranlar burada; yıla göre değişen rakamlar (asgari ücret, damga vergisi) parametrelerden gelir.
import { round2 } from './tax.js';
import { serviceLength, noticeWeeks } from './severance.js';

/**
 * İşsizlik ödeneği (4447 sayılı Kanun md. 50-51).
 * Günlük ödenek = son 4 ayın günlük ortalama brüt kazancının %40'ı; aylık tutar brüt asgari ücretin %80'ini geçemez.
 * Süre: son 3 yılda 600 gün → 180 gün, 900 gün → 240 gün, 1080 gün → 300 gün.
 */
export const UNEMPLOYMENT = { rate: 0.4, capRate: 0.8 };
export function unemploymentDays(premiumDays) {
  if (premiumDays >= 1080) return 300;
  if (premiumDays >= 900) return 240;
  if (premiumDays >= 600) return 180;
  return 0;
}
export function calculateUnemployment(i) {
  if (!(i.avgGross > 0)) throw new Error('Son 4 ayın ortalama brüt maaşını girin.');
  if (!(i.minWageGross > 0)) throw new Error('Bu yılın brüt asgari ücreti henüz açıklanmadı.');
  const raw = round2(i.avgGross * UNEMPLOYMENT.rate);
  const cap = round2(i.minWageGross * UNEMPLOYMENT.capRate);
  const gross = Math.min(raw, cap);
  const stamp = round2(gross * (i.stampRate || 0));
  const net = round2(gross - stamp);
  const days = unemploymentDays(i.premiumDays || 0);
  return { raw, cap, capped: raw > cap, gross, stamp, net, days, months: days / 30,
    totalNet: round2(net * days / 30), eligible: days > 0 && i.continuous !== false };
}

/** İhbar tazminatı: hizmet süresine göre 2-8 haftalık brüt ücret; gelir ve damga vergisi kesilir. */
export function calculateNotice(i) {
  if (!(i.grossWage > 0)) throw new Error('Brüt ücret sıfırdan büyük olmalı.');
  const service = serviceLength(i.start, i.end);
  const base = round2(i.grossWage + (i.extras > 0 ? i.extras : 0));
  const weeks = noticeWeeks(service.totalDays);
  const gross = round2(base / 30 * weeks * 7);
  const tax = round2(gross * (i.taxRate || 0));
  const stamp = round2(gross * (i.stampRate || 0));
  return { service, base, weeks, days: weeks * 7, gross, tax, stamp, net: round2(gross - tax - stamp) };
}

/**
 * Fazla mesai (İş Kanunu md. 41, 47): saatlik ücret = aylık brüt / 225.
 * Fazla çalışma %50 zamlı (1,5 kat), fazla sürelerle çalışma %25 zamlı (1,25 kat),
 * ulusal bayram ve genel tatilde çalışılan her gün için ayrıca 1 günlük ücret (aylık / 30).
 */
export function calculateOvertime(i) {
  if (!(i.grossWage > 0)) throw new Error('Brüt maaş sıfırdan büyük olmalı.');
  const n = (v) => (v > 0 ? v : 0);
  const hourly = i.grossWage / 225;
  const daily = i.grossWage / 30;
  const overtime = round2(n(i.hours50) * hourly * 1.5);
  const extended = round2(n(i.hours25) * hourly * 1.25);
  const holiday = round2(n(i.holidayDays) * daily);
  const gross = round2(overtime + extended + holiday);
  const sgk = round2(gross * (n(i.sgkRate) + n(i.unemploymentRate)));
  const tax = round2((gross - sgk) * n(i.taxRate));
  const stamp = round2(gross * n(i.stampRate));
  return { hourly: round2(hourly), daily: round2(daily), overtime, extended, holiday, gross, sgk, tax, stamp,
    net: round2(gross - sgk - tax - stamp) };
}

/** Yaş (tam yıl, ay, gün) ve sonraki doğum gününe kalan gün. */
export function calculateAge(birthIso, refIso) {
  const [by, bm, bd] = birthIso.split('-').map(Number);
  const [ry, rm, rd] = refIso.split('-').map(Number);
  const b = Date.UTC(by, bm - 1, bd), r = Date.UTC(ry, rm - 1, rd);
  if (!(r >= b)) throw new Error('Doğum tarihi bugünden sonra olamaz.');
  let y = ry - by, m = rm - bm, d = rd - bd;
  if (d < 0) { m -= 1; d += new Date(Date.UTC(ry, rm - 1, 0)).getUTCDate(); }
  if (m < 0) { y -= 1; m += 12; }
  const totalDays = Math.round((r - b) / 86400000);
  // 29 Şubat doğumlular artık olmayan yıllarda 28 Şubat'ta kutlar
  const next = (year) => { const dt = new Date(Date.UTC(year, bm - 1, bd)); return dt.getUTCMonth() === bm - 1 ? dt : new Date(Date.UTC(year, bm - 1, 28)); };
  let nb = next(ry);
  if (nb.getTime() < r) nb = next(ry + 1);
  return { years: y, months: m, days: d, totalDays, totalMonths: y * 12 + m, nextBirthdayDays: Math.round((nb - r) / 86400000) };
}

/**
 * Yıllık ücretli izin (İş Kanunu md. 53): 1-5 yıl (5 dahil) 14 gün, 5-15 yıl 20 gün, 15 yıl (dahil) ve üstü 26 gün.
 * 18 yaş ve altı ile 50 yaş ve üstü çalışanlara en az 20 gün. Yer altı işlerinde 4 gün eklenir.
 */
export function leaveDays(serviceYears, age, underground = false) {
  if (serviceYears < 1) return 0;
  let days = serviceYears <= 5 ? 14 : serviceYears < 15 ? 20 : 26;
  if (age !== null && age !== undefined && (age <= 18 || age >= 50)) days = Math.max(days, 20);
  return underground ? days + 4 : days;
}
export function calculateLeave(i) {
  const s = serviceLength(i.start, i.ref);
  const age = i.birth ? calculateAge(i.birth, i.ref).years : null;
  // Kanundaki "5 yıl dahil": tam 5 yılını dolduran kişi o yıl hâlâ 14 gün alır; 6. yılda 20'ye çıkar.
  const yearsForRule = s.years;
  const days = leaveDays(yearsForRule, age, i.underground);
  return { service: s, age, days, eligible: s.years >= 1 };
}

/**
 * Rapor parası (geçici iş göremezlik ödeneği), 5510 sayılı Kanun md. 17-18
 * (7537 sayılı Kanunla değişik: günlük kazanç son 12 ayın prime esas kazancı ÷ prim günü).
 * - Günlük kazanç, günlük alt sınır (brüt asgari ücret ÷ 30) ile üst sınır (SGK tavanı ÷ 30) arasında kalır.
 * - Hastalık ve analıkta son bir yılda 180 günden az prim varsa günlük kazanç en çok alt sınırın 2 katı alınır.
 * - Ayakta tedavide 2/3, yatarak tedavide 1/2 ödenir. Analık ödeneği 2/3'tür.
 * - Hastalıkta raporun 3. gününden, iş kazası ve meslek hastalığında ilk günden ödenir.
 * - Hastalık ve analıkta son bir yılda en az 90 gün kısa vadeli sigorta primi gerekir.
 * - Analıkta (7578 sayılı Kanun) doğumdan önce 8, sonra 16 hafta; çoğul gebelikte +2 hafta.
 */
export const SICK_PAY = { outpatient: 2 / 3, inpatient: 1 / 2, waitingDays: 2, minPremiumDays: 90, fullDays: 180,
  maternityWeeks: 24, multipleExtraWeeks: 2 };
export function calculateSickPay(i) {
  const type = i.type; // 'hastalik' | 'is_kazasi' | 'analik'
  if (!['hastalik', 'is_kazasi', 'analik'].includes(type)) throw new Error('Rapor türünü seçin.');
  if (!(i.earnings > 0)) throw new Error('Son 12 ayın brüt kazancını girin.');
  if (!(i.premiumDays > 0) || i.premiumDays > 366) throw new Error('Son 12 aydaki prim gününü 1 ile 365 arasında girin.');
  if (!(i.minWageGross > 0) || !(i.ceilingMonthly > 0)) throw new Error('Asgari ücret ve SGK tavanı verisi yok.');
  const floor = i.minWageGross / 30, ceil = i.ceilingMonthly / 30;
  const raw = i.earnings / i.premiumDays;
  let daily = Math.min(Math.max(raw, floor), ceil);
  let limited = false;
  if (type !== 'is_kazasi' && i.premiumDays < SICK_PAY.fullDays && daily > floor * 2) { daily = floor * 2; limited = true; }
  const eligible = type === 'is_kazasi' || i.premiumDays >= SICK_PAY.minPremiumDays;
  const ratio = type !== 'analik' && i.inpatient ? SICK_PAY.inpatient : SICK_PAY.outpatient;
  let reportDays, paidDays;
  if (type === 'analik') {
    reportDays = (SICK_PAY.maternityWeeks + (i.multiple ? SICK_PAY.multipleExtraWeeks : 0)) * 7;
    paidDays = reportDays;
  } else {
    reportDays = Math.round(i.reportDays);
    if (!(reportDays > 0)) throw new Error('Rapor gün sayısını girin.');
    paidDays = type === 'hastalik' ? Math.max(0, reportDays - SICK_PAY.waitingDays) : reportDays;
  }
  const dailyPay = round2(daily * ratio);
  return { type, raw: round2(raw), daily: round2(daily), floor: round2(floor), ceil: round2(ceil), limited, ratio, eligible,
    reportDays, paidDays, dailyPay, total: eligible ? round2(dailyPay * paidDays) : 0 };
}
