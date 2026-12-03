// Ev alım-satım masrafları. Oran içermez: tüm oranlar parametre nesnesinden gelir.
import { round2 } from './tax.js';

export const REQUIRED_PROPERTY = [
  'title_deed_fee_rate_buyer',
  'title_deed_fee_rate_seller',
  'agent_commission_cap_total_rate',
  'agent_commission_buyer_share',
  'agent_commission_vat_rate',
];

/**
 * @param {object} p  { anahtar: değer }
 * @param {object} input {
 *   price: tapuda beyan edilen satış bedeli,
 *   commissionRate: emlakçıyla anlaşılan toplam oran (boşsa yasal üst sınır),
 *   buyerShare: komisyonun alıcı payı (boşsa parametre),
 *   useAgent: emlakçı var mı,
 *   revolvingFee: döner sermaye tutarı (kullanıcı girer; parametre doğrulanmışsa o)
 * }
 */
export function calculateProperty(p, input) {
  const missing = REQUIRED_PROPERTY.filter((k) => typeof p[k] !== 'number');
  if (missing.length) throw new Error('Eksik parametre: ' + missing.join(', '));
  const price = input.price;
  if (!(price > 0)) throw new Error('Satış bedeli pozitif olmalı.');

  const cap = p.agent_commission_cap_total_rate;
  const rate = input.useAgent === false ? 0 : (typeof input.commissionRate === 'number' ? input.commissionRate : cap);
  if (!(rate >= 0)) throw new Error('Komisyon oranı sıfır veya pozitif olmalı.');
  const buyerShare = typeof input.buyerShare === 'number' ? input.buyerShare : p.agent_commission_buyer_share;
  if (!(buyerShare >= 0 && buyerShare <= 1)) throw new Error('Alıcı payı 0 ile 1 arasında olmalı.');

  const commissionTotal = round2(price * rate);
  const side = (share, deedRate, revolving) => {
    const deedFee = round2(price * deedRate);
    const commission = round2(commissionTotal * share);
    const vat = round2(commission * p.agent_commission_vat_rate);
    const rev = round2(revolving || 0);
    return { deedFee, commission, vat, revolving: rev, total: round2(deedFee + commission + vat + rev) };
  };
  const buyer = side(buyerShare, p.title_deed_fee_rate_buyer, input.revolvingFee);
  const seller = side(1 - buyerShare, p.title_deed_fee_rate_seller, 0);
  return {
    rate, cap, overCap: rate > cap, commissionTotal, buyer, seller,
    grandTotal: round2(buyer.total + seller.total),
    sellerNet: round2(price - seller.total),
  };
}
