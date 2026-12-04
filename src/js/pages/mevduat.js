import { calculateDeposit, withholdingKeyFor } from '../calc/finance.js';
import { boot, getSection, setupYears, renderParams, renderLaw, latestUsable, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, num, pct, date, todayIso, t, $, el } from '../ui.js';

const form = $('#calc');
const out = $('#result');
let last = null;
const v = (f) => { const n = parseNum(f.value); return n === null || Number.isNaN(n) ? null : n; };
const row = (label, val, minus = false) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', { class: 'num' }, (minus && val ? '− ' : '') + val));
const table = (rows, foot) => el('div', { class: 'table-wrap' }, el('table', { class: 'months' }, el('tbody', {}, rows), foot ? el('tfoot', {}, foot) : ''));
const card = (label, value, hl = false) => el('div', { class: 'card' + (hl ? ' hl' : '') }, el('span', {}, label), el('strong', {}, value));
const wire = (run, summary, changeFields = []) => {
  setupActions(summary);
  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  for (const f of changeFields) f.addEventListener('change', () => run());
  run(false);
};

const { data } = await boot();
readQuery(form);
const today = todayIso();
/** Yürürlükteki stopaj: açıklanmış ve geçerlilik süresi dolmamış en yeni değer. */
function currentWithholding(key) {
  for (const y of Object.keys(data.years).sort().reverse()) {
    const e = data.years[y]?.savings?.[key];
    if (!e || e.value === null || !['verified', 'announced'].includes(e.status)) continue;
    if (e.valid_until && today > e.valid_until) continue;
    if (e.effective_date && today < e.effective_date) continue;
    return { year: y, value: e.value };
  }
  return null;
}
const lastSavingsYear = Object.keys(data.years).sort().reverse().find((y) => data.years[y]?.savings?.deposit_withholding_upto_6m?.value !== null && data.years[y]?.savings);
if (lastSavingsYear) renderParams($('#params'), getSection(data, lastSavingsYear, 'savings'), ['deposit_withholding_upto_6m', 'deposit_withholding_upto_1y', 'deposit_withholding_over_1y']);

function run(save = true) {
  const amount = v(form.tutar), rate = v(form.faiz), days = Math.round(v(form.gun) ?? 0);
  if (!(amount > 0)) return showError(out, t('js.err_amount'));
  const key = withholdingKeyFor(days || 1);
  const cur = currentWithholding(key);
  form.stopaj.placeholder = cur ? num(cur.value * 100, 1) : '';
  const manual = v(form.stopaj);
  const wh = manual !== null ? manual / 100 : cur ? cur.value : null;
  if (wh === null) return showError(out, t('mevduat.wh_missing'));
  let r;
  try { r = calculateDeposit({ principal: amount, annualRate: (rate ?? NaN) / 100, days, withholding: wh }); }
  catch (e) { return showError(out, e.message); }
  last = { ...r, amount, days };
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('mevduat.r_net'), tl(r.net), true), card(t('mevduat.r_total'), tl(r.total)), card(t('mevduat.r_gross'), tl(r.gross))),
    table([row(t('mevduat.l_gross'), tl(r.gross)), row(t('mevduat.l_tax', { rate: pct(wh) }), tl(r.tax), true), row(t('mevduat.l_net'), tl(r.net)),
      row(t('mevduat.l_eff'), pct(r.netAnnualRate))], row(t('mevduat.l_total'), tl(r.total))),
  );
  const ex = currentWithholding('deposit_withholding_upto_6m');
  if (ex) $('#example').textContent = t('mevduat.example', { rate: pct(ex.value),
    net: tl(calculateDeposit({ principal: 100000, annualRate: 0.45, days: 32, withholding: ex.value }).net) });
}
wire(run, () => (last ? t('mevduat.share', { amount: tl(last.amount), days: last.days, net: tl(last.net) }) : t('mevduat.h1')));
