import { calculateProperty, REQUIRED_PROPERTY } from '../calc/property.js';
import { boot, getSection, setupYears, renderParams, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, pct, t, $, el } from '../ui.js';

const PARAM_KEYS = [...REQUIRED_PROPERTY, 'revolving_fund_fee_amount'];
const form = $('#calc');
const out = $('#result');
let last = null;

const { data, defaultYear } = await boot();
readQuery(form);
setupYears(data, form.yil, 'property', REQUIRED_PROPERTY, defaultYear);

function run(save = true) {
  const s = getSection(data, form.yil.value, 'property');
  renderParams($('#params'), s, PARAM_KEYS);
  const p = s.values;
  form.oran.placeholder = p.agent_commission_cap_total_rate ? String(p.agent_commission_cap_total_rate * 100).replace('.', ',') : '';
  const price = parseNum(form.fiyat.value);
  if (!(price > 0)) return showError(out, t('js.err_amount'));
  const rate = parseNum(form.oran.value);
  const share = parseNum(form.pay.value);
  let revolving = parseNum(form.doner.value);
  const revolvingKnown = typeof p.revolving_fund_fee_amount === 'number';
  if ((revolving === null || Number.isNaN(revolving)) && revolvingKnown) revolving = p.revolving_fund_fee_amount;
  let r;
  try {
    r = calculateProperty(p, {
      price, useAgent: form.emlakci.checked,
      commissionRate: rate === null || Number.isNaN(rate) ? undefined : rate / 100,
      buyerShare: share === null || Number.isNaN(share) ? undefined : share / 100,
      revolvingFee: revolving || 0,
    });
  } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);

  const row = (label, b, sv) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', { class: 'num' }, tl(b)), el('td', { class: 'num' }, tl(sv)));
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' },
      el('div', { class: 'card hl' }, el('span', {}, t('ev.r_buyer')), el('strong', {}, tl(r.buyer.total))),
      el('div', { class: 'card' }, el('span', {}, t('ev.r_seller')), el('strong', {}, tl(r.seller.total))),
      el('div', { class: 'card' }, el('span', {}, t('ev.r_seller_net')), el('strong', {}, tl(r.sellerNet)))),
    el('div', { class: 'table-wrap' }, el('table', { class: 'months' },
      el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', { scope: 'col' }, t('ev.buyer')), el('th', { scope: 'col' }, t('ev.seller')))),
      el('tbody', {},
        row(t('ev.deed_fee'), r.buyer.deedFee, r.seller.deedFee),
        row(t('ev.commission', { rate: pct(r.rate) }), r.buyer.commission, r.seller.commission),
        row(t('ev.vat', { rate: pct(p.agent_commission_vat_rate) }), r.buyer.vat, r.seller.vat),
        row(t('ev.revolving'), r.buyer.revolving, r.seller.revolving)),
      el('tfoot', {}, row(t('maas.total'), r.buyer.total, r.seller.total)))),
    !revolvingKnown && !revolving ? el('p', { class: 'note' }, t('ev.revolving_unknown')) : '',
    r.overCap ? el('p', { class: 'error' }, t('ev.over_cap', { rate: pct(r.cap) })) : '',
    s.announced.length ? el('p', { class: 'muted' }, t('js.announced_note')) : '',
  );
  try {
    const ex = calculateProperty(p, { price: 5000000 });
    $('#example').textContent = t('ev.example', { deed: tl(ex.buyer.deedFee), commission: tl(ex.buyer.commission),
      vat: tl(ex.buyer.vat), total: tl(ex.buyer.total - ex.buyer.revolving) });
  } catch { /* parametre eksik */ }
}

setupActions(() => (last ? t('ev.share', { buyer: tl(last.buyer.total), seller: tl(last.seller.total) }) : t('ev.h1')));
form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const f of [form.yil, form.emlakci]) f.addEventListener('change', () => run());
run(false);
