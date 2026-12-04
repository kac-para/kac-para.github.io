// Kurye aylık net kazancı. Oran içermez: yakıt fiyatı ve Bağ-Kur primi parametrelerden,
// diğer her şey kullanıcının kendi rakamlarından gelir.
import { round2 } from './tax.js';

/**
 * @param {object} i {
 *   packages, perPackage: aylık toplam paket sayısı ve (ilk) paket başı ücret,
 *   packages2, perPackage2: çoklu siparişte 2. paket olarak taşınan paket sayısı ve ücreti (isteğe bağlı),
 *   packages3, perPackage3: 3. ve sonraki paket olarak taşınan paket sayısı ve ücreti (isteğe bağlı),
 *   hours: aylık çalışma saati (isteğe bağlı, saatlik kazanç için),
 *   km, perKm: aylık km ve km başı ücret (yoksa 0),
 *   tips: aylık bahşiş/prim,
 *   commissionRate: platformun kestiği oran (0-1),
 *   consumption: 100 km'de litre, fuelPrice: litre fiyatı,
 *   maintenance: aylık bakım/lastik/telefon gideri,
 *   bagkur: aylık Bağ-Kur primi,
 *   taxRate: kazançtan kesilen vergi oranı (0-1), kullanıcı girer
 * }
 */
export function calculateCourier(i) {
  const n = (v) => (typeof v === 'number' && v >= 0 ? v : 0);
  if (!(n(i.packages) > 0 || n(i.km) > 0)) throw new Error('Paket sayısı veya km girin.');
  if (n(i.commissionRate) > 1 || n(i.taxRate) > 1) throw new Error('Oranlar yüzde 100\'ü geçemez.');

  const c2 = n(i.packages2), c3 = n(i.packages3);
  const c1 = n(i.packages) - c2 - c3;
  if (c1 < 0) throw new Error('2. ve 3. paket sayılarının toplamı, toplam paket sayısını geçemez.');
  const p2 = i.perPackage2 == null ? n(i.perPackage) : n(i.perPackage2);
  const p3 = i.perPackage3 == null ? p2 : n(i.perPackage3);
  const tiers = {
    first: { count: c1, price: n(i.perPackage), amount: round2(c1 * n(i.perPackage)) },
    second: { count: c2, price: p2, amount: round2(c2 * p2) },
    third: { count: c3, price: p3, amount: round2(c3 * p3) },
  };
  const packageIncome = round2(tiers.first.amount + tiers.second.amount + tiers.third.amount);
  const gross = round2(packageIncome + n(i.km) * n(i.perKm) + n(i.tips));
  const commission = round2(gross * n(i.commissionRate));
  const tax = round2((gross - commission) * n(i.taxRate));
  const fuelLitres = round2(n(i.km) * n(i.consumption) / 100);
  const fuel = round2(fuelLitres * n(i.fuelPrice));
  const maintenance = round2(n(i.maintenance));
  const bagkur = round2(n(i.bagkur));
  const net = round2(gross - commission - tax - fuel - maintenance - bagkur);
  return {
    packageIncome, tiers, gross, commission, tax, fuelLitres, fuel, maintenance, bagkur, net,
    perPackage: n(i.packages) > 0 ? round2(net / n(i.packages)) : null,
    perKm: n(i.km) > 0 ? round2(net / n(i.km)) : null,
    perHour: n(i.hours) > 0 ? round2(net / n(i.hours)) : null,
    grossPerHour: n(i.hours) > 0 ? round2(gross / n(i.hours)) : null,
    yearly: round2(net * 12),
  };
}
