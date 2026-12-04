import { calculateVat } from '../calc/finance.js';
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

await boot();
readQuery(form);
renderLaw($('#params'), t('kdv.law'));
$('#example').textContent = t('kdv.example');
const other = form.diger.closest('label');
function run(save = true) {
  other.hidden = form.oran.value !== 'diger';
  const amount = v(form.tutar);
  if (!(amount > 0)) return showError(out, t('js.err_amount'));
  const rate = form.oran.value === 'diger' ? (v(form.diger) ?? NaN) / 100 : Number(form.oran.value) / 100;
  let r;
  try { r = calculateVat({ amount, rate, included: form.mod.value === 'dahil' }); }
  catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('kdv.r_vat'), tl(r.vat), true), card(t('kdv.r_base'), tl(r.base)), card(t('kdv.r_total'), tl(r.total))),
    table([row(t('kdv.r_base'), tl(r.base)), row(t('kdv.r_vat') + ' (' + pct(rate) + ')', tl(r.vat))], row(t('kdv.r_total'), tl(r.total))),
  );
}
wire(run, () => (last ? t('kdv.share', { total: tl(last.total), vat: tl(last.vat), base: tl(last.base) }) : t('kdv.h1')), [...form.mod, ...form.oran]);
