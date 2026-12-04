import { calculateLoan } from '../calc/finance.js';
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
const kkdf = latestUsable(data, 'loans', 'loan_kkdf_consumer_rate');
const bsmv = latestUsable(data, 'loans', 'loan_bsmv_consumer_rate');
if (kkdf) renderParams($('#params'), getSection(data, kkdf.year, 'loans'), ['loan_kkdf_consumer_rate', 'loan_bsmv_consumer_rate']);

function run(save = true) {
  const amount = v(form.tutar), rate = v(form.faiz), months = v(form.vade);
  if (!(amount > 0)) return showError(out, t('js.err_amount'));
  const housing = form.tur.value === 'konut';
  if (!housing && (!kkdf || !bsmv)) return showError(out, t('js.not_announced'));
  const tk = housing ? 0 : kkdf.value, tb = housing ? 0 : bsmv.value;
  let r;
  try { r = calculateLoan({ principal: amount, monthlyRate: (rate ?? NaN) / 100, months: Math.round(months ?? 0), kkdf: tk, bsmv: tb }); }
  catch (e) { return showError(out, e.message); }
  last = { ...r, amount };
  if (save) writeQuery(form);
  const rows = [row(t('kredi.l_principal'), tl(amount)), row(t('kredi.l_interest'), tl(r.interest))];
  if (!housing) rows.push(row(t('kredi.l_kkdf', { rate: pct(tk) }), tl(r.kkdf)), row(t('kredi.l_bsmv', { rate: pct(tb) }), tl(r.bsmv)));
  const plan = el('details', { class: 'plan' }, el('summary', {}, t('kredi.plan')),
    el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['p_month', 'p_payment', 'p_principal', 'p_interest', ...(housing ? [] : ['p_tax']), 'p_balance']
        .map((k, i) => el('th', { class: i ? 'num' : '' }, t('kredi.' + k))))),
      el('tbody', {}, r.schedule.map((x) => el('tr', {}, el('td', {}, x.month), el('td', { class: 'num' }, tl(x.payment)),
        el('td', { class: 'num' }, tl(x.principal)), el('td', { class: 'num' }, tl(x.interest)),
        housing ? '' : el('td', { class: 'num' }, tl(Math.round((x.kkdf + x.bsmv) * 100) / 100)), el('td', { class: 'num' }, tl(x.balance))))))));
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('kredi.r_payment'), tl(r.payment), true), card(t('kredi.r_total'), tl(r.total)), card(t('kredi.r_cost'), tl(r.cost))),
    table(rows, row(t('kredi.l_total'), tl(r.total))),
    housing ? el('p', { class: 'muted' }, t('kredi.housing_note')) : '',
    el('p', { class: 'muted' }, t('kredi.fees_note')),
    plan,
  );
  if (kkdf && bsmv) {
    const ex = calculateLoan({ principal: 100000, monthlyRate: 0.03, months: 12, kkdf: kkdf.value, bsmv: bsmv.value });
    $('#example').textContent = t('kredi.example', { payment: tl(ex.payment), total: tl(ex.total) });
  }
}
wire(run, () => (last ? t('kredi.share', { amount: tl(last.amount), payment: tl(last.payment), total: tl(last.total) }) : t('kredi.h1')), [...form.tur]);
