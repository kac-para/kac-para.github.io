// Kredi, mevduat, KDV, yüzde ve enflasyon hesapları. Oran içermez: vergi oranları parametrelerden,
// enflasyon serisi data/inflation.json'dan gelir.
import { round2 } from './tax.js';

/**
 * Eşit taksitli kredi. Bankaların uyguladığı yöntem: aylık faize KKDF ve BSMV eklenerek taksit bulunur.
 * @param {object} i { principal, monthlyRate (0-1), months, kkdf (0-1), bsmv (0-1) }
 */
export function calculateLoan(i) {
  if (!(i.principal > 0)) throw new Error('Kredi tutarı sıfırdan büyük olmalı.');
  if (!(Number.isInteger(i.months) && i.months > 0 && i.months <= 480)) throw new Error('Vade 1 ile 480 ay arasında olmalı.');
  if (!(i.monthlyRate >= 0 && i.monthlyRate < 1)) throw new Error('Aylık faiz oranı 0 ile 100 arasında olmalı.');
  const kkdf = i.kkdf || 0, bsmv = i.bsmv || 0;
  const r = i.monthlyRate * (1 + kkdf + bsmv);
  const n = i.months;
  const payment = r === 0 ? i.principal / n : i.principal * r / (1 - Math.pow(1 + r, -n));
  const schedule = [];
  let balance = i.principal;
  const tot = { interest: 0, kkdf: 0, bsmv: 0 };
  for (let m = 1; m <= n; m++) {
    const interest = balance * i.monthlyRate;
    const k = interest * kkdf, b = interest * bsmv;
    let principalPart = payment - interest - k - b;
    if (m === n) principalPart = balance;            // son taksitte kalan kuruş farkı kapanır
    balance -= principalPart;
    tot.interest += interest; tot.kkdf += k; tot.bsmv += b;
    schedule.push({ month: m, payment: round2(principalPart + interest + k + b), principal: round2(principalPart),
      interest: round2(interest), kkdf: round2(k), bsmv: round2(b), balance: round2(Math.max(balance, 0)) });
  }
  const total = schedule.reduce((s, x) => s + x.payment, 0);
  return { payment: round2(payment), total: round2(total), interest: round2(tot.interest), kkdf: round2(tot.kkdf),
    bsmv: round2(tot.bsmv), cost: round2(total - i.principal), schedule };
}

/** Vadeye göre stopaj anahtarı: 6 aya kadar (dahil), 1 yıla kadar (dahil), 1 yıldan uzun. Gün olarak. */
export function withholdingKeyFor(days) {
  if (days <= 182) return 'deposit_withholding_upto_6m';
  if (days <= 365) return 'deposit_withholding_upto_1y';
  return 'deposit_withholding_over_1y';
}

/** Vadeli mevduat: brüt faiz = anapara × yıllık oran × gün / 365; stopaj düşülür. */
export function calculateDeposit(i) {
  if (!(i.principal > 0)) throw new Error('Tutar sıfırdan büyük olmalı.');
  if (!(Number.isInteger(i.days) && i.days > 0 && i.days <= 3650)) throw new Error('Vade 1 ile 3650 gün arasında olmalı.');
  if (!(i.annualRate >= 0 && i.annualRate < 5)) throw new Error('Faiz oranını kontrol edin.');
  if (!(i.withholding >= 0 && i.withholding < 1)) throw new Error('Stopaj oranını kontrol edin.');
  const gross = round2(i.principal * i.annualRate * i.days / 365);
  const tax = round2(gross * i.withholding);
  const net = round2(gross - tax);
  return { gross, tax, net, total: round2(i.principal + net), netAnnualRate: net / i.principal * 365 / i.days };
}

/** KDV: dahil fiyattan ayırma veya hariç fiyata ekleme. */
export function calculateVat(i) {
  if (!(i.amount > 0)) throw new Error('Tutar sıfırdan büyük olmalı.');
  if (!(i.rate >= 0 && i.rate < 1)) throw new Error('KDV oranını kontrol edin.');
  if (i.included) {
    const base = round2(i.amount / (1 + i.rate));
    return { base, vat: round2(i.amount - base), total: round2(i.amount) };
  }
  const vat = round2(i.amount * i.rate);
  return { base: round2(i.amount), vat, total: round2(i.amount + vat) };
}

/** Yüzde ve indirim hesapları. */
export function percentOf(amount, pct) { return round2(amount * pct / 100); }
export function discount(price, pct) {
  if (!(price > 0)) throw new Error('Fiyat sıfırdan büyük olmalı.');
  if (!(pct >= 0 && pct <= 100)) throw new Error('İndirim oranı 0 ile 100 arasında olmalı.');
  const off = round2(price * pct / 100);
  return { off, price: round2(price - off) };
}
export function changeRate(from, to) {
  if (!(from > 0)) throw new Error('İlk değer sıfırdan büyük olmalı.');
  return (to - from) / from;
}

/**
 * Enflasyon: A yılı sonundaki para, B yılı sonunda kaç TL eder?
 * Yıl sonu (Aralık) yıllık TÜFE değişimleri zincirlenir.
 */
export function inflationFactor(series, fromYear, toYear) {
  const a = Number(fromYear), b = Number(toYear);
  if (!(b > a)) throw new Error('Bitiş yılı başlangıç yılından sonra olmalı.');
  let f = 1;
  for (let y = a + 1; y <= b; y++) {
    const r = series[String(y)];
    if (typeof r !== 'number') throw new Error(`${y} yılı enflasyon verisi yok.`);
    f *= 1 + r;
  }
  return f;
}
export function calculateInflation(series, i) {
  if (!(i.amount > 0)) throw new Error('Tutar sıfırdan büyük olmalı.');
  const f = inflationFactor(series, i.fromYear, i.toYear);
  return { factor: f, value: round2(i.amount * f), cumulative: f - 1, lostPower: 1 - 1 / f,
    realValue: round2(i.amount / f) };
}

/** Yakıt maliyeti. */
export function calculateFuel(i) {
  if (!(i.km > 0)) throw new Error('Mesafe sıfırdan büyük olmalı.');
  if (!(i.consumption > 0)) throw new Error('Yakıt tüketimini girin.');
  if (!(i.price > 0)) throw new Error('Yakıt fiyatını girin.');
  const litres = i.km * i.consumption / 100;
  const cost = round2(litres * i.price);
  const people = i.people > 0 ? i.people : 1;
  return { litres: round2(litres), cost, perKm: round2(cost / i.km), perPerson: round2(cost / people),
    roundTrip: round2(cost * 2) };
}

/**
 * Kredi kartı asgari ödeme: kart limitine göre oran (BDDK kararı).
 * tiers = [{ upTo: 100000, rate: 0.2 }, { upTo: 200000, rate: 0.3 }, { upTo: null, rate: 0.4 }] ; upTo dahildir.
 */
export function cardMinimumRate(limit, tiers) {
  for (const tr of tiers) if (tr.upTo === null || limit <= tr.upTo) return tr.rate;
  throw new Error('Oran bulunamadı.');
}
export function calculateCardMinimum(i) {
  if (!(i.limit > 0)) throw new Error('Kart limitini girin.');
  if (!(i.debt > 0)) throw new Error('Dönem borcunu girin.');
  const rate = cardMinimumRate(i.limit, i.tiers);
  const minimum = round2(i.debt * rate);
  return { rate, minimum, remaining: round2(i.debt - minimum) };
}
