import { calculateInflation } from '../calc/finance.js';
import { basePath } from '../params.js';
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
const infl = await fetch(basePath() + '/data/inflation.json', { cache: 'no-cache' }).then((r) => r.json());
const series = infl.annual_december;
const years = Object.keys(series).map(Number).sort((a, b) => a - b);
const first = years[0] - 1, lastYear = years[years.length - 1];
for (let y = first; y < lastYear; y++) form.bas.append(el('option', { value: y }, y));
for (let y = first + 1; y <= lastYear; y++) form.bit.append(el('option', { value: y }, y));
form.bas.value = String(lastYear - 5); form.bit.value = String(lastYear);
readQuery(form);

// Kaynak tablosu
const box = $('#params');
box.innerHTML = '';
box.append(el('div', { class: 'table-wrap' }, el('table', { class: 'params' },
  el('thead', {}, el('tr', {}, el('th', {}, t('enflasyon.table_year')), el('th', { class: 'num' }, t('enflasyon.table_rate')))),
  el('tbody', {}, [...years].reverse().map((y) => el('tr', {}, el('th', { scope: 'row' }, y), el('td', { class: 'num' }, pct(series[y]))))))),
  el('p', { class: 'muted' }, t('js.sources') + ': ', el('a', { href: infl.source.url, rel: 'nofollow noopener', target: '_blank' }, infl.source.name),
    infl.last_checked ? ' · ' + t('js.last_checked', { date: date(infl.last_checked) }) : ''));
if (infl.latest) {
  const [ly, lm] = infl.latest.month.split('-').map(Number);
  const month = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' }).format(new Date(ly, lm - 1, 1));
  box.append(el('p', { class: 'muted' }, t('enflasyon.latest', { month, rate: pct(infl.latest.annual) })));
}
const ex = calculateInflation(series, { amount: 1000, fromYear: 2020, toYear: 2025 });
$('#example').textContent = t('enflasyon.example', { value: tl(ex.value), cum: pct(ex.cumulative) });

function run(save = true) {
  const amount = v(form.tutar);
  if (!(amount > 0)) return showError(out, t('js.err_amount'));
  let r;
  try { r = calculateInflation(series, { amount, fromYear: form.bas.value, toYear: form.bit.value }); }
  catch (e) { return showError(out, e.message); }
  last = { ...r, amount, from: form.bas.value, to: form.bit.value };
  if (save) writeQuery(form);
  out.innerHTML = '';
  const yrs = years.filter((y) => y > Number(form.bas.value) && y <= Number(form.bit.value));
  out.append(
    el('div', { class: 'cards' }, card(t('enflasyon.r_value'), tl(r.value), true), card(t('enflasyon.r_cum'), pct(r.cumulative)), card(t('enflasyon.r_lost'), pct(r.lostPower))),
    el('p', {}, t('enflasyon.real', { to: form.bit.value, from: form.bas.value, amount: tl(amount), real: tl(r.realValue) })),
    table(yrs.map((y) => row(t('enflasyon.table_rate') + ' ' + y, pct(series[y])))),
  );
}
wire(run, () => (last ? t('enflasyon.share', { from: last.from, to: last.to, amount: tl(last.amount), value: tl(last.value), cum: pct(last.cumulative) }) : t('enflasyon.h1')),
  [form.bas, form.bit]);
