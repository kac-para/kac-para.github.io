// Kurye aylık net kazancı. Oran içermez: yakıt fiyatı ve Bağ-Kur primi parametrelerden,
// diğer her şey kullanıcının kendi rakamlarından gelir.
import { round2 } from './tax.js';

/**
 * @param {object} i {
 *   packages, perPackage: aylık paket sayısı ve paket başı ücret,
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

  const gross = round2(n(i.packages) * n(i.perPackage) + n(i.km) * n(i.perKm) + n(i.tips));
  const commission = round2(gross * n(i.commissionRate));
  const tax = round2((gross - commission) * n(i.taxRate));
  const fuelLitres = round2(n(i.km) * n(i.consumption) / 100);
  const fuel = round2(fuelLitres * n(i.fuelPrice));
  const maintenance = round2(n(i.maintenance));
  const bagkur = round2(n(i.bagkur));
  const net = round2(gross - commission - tax - fuel - maintenance - bagkur);
  return {
    gross, commission, tax, fuelLitres, fuel, maintenance, bagkur, net,
    perPackage: n(i.packages) > 0 ? round2(net / n(i.packages)) : null,
    perKm: n(i.km) > 0 ? round2(net / n(i.km)) : null,
    yearly: round2(net * 12),
  };
}
