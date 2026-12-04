import { discount, percentOf, changeRate } from '../calc/finance.js';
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
renderLaw($('#params'), t('yuzde.law'));
$('#example').textContent = t('yuzde.example');
let text = '';
function labels() {
  const m = { indirim: 'discount', yuzde: 'percent', degisim: 'change' }[form.mod.value];
  $('#lab-a').textContent = t('yuzde.a_' + m);
  $('#lab-b').textContent = t('yuzde.b_' + m);
}
function run(save = true) {
  labels();
  const a = v(form.a), b = v(form.b);
  if (a === null || b === null) return showError(out, t('js.err_amount'));
  out.innerHTML = '';
  try {
    if (form.mod.value === 'indirim') {
      const r = discount(a, b);
      text = `${tl(a)} − %${num(b, 2)} = ${tl(r.price)}`;
      out.append(el('div', { class: 'cards' }, card(t('yuzde.r_price'), tl(r.price), true), card(t('yuzde.r_off'), tl(r.off))));
    } else if (form.mod.value === 'yuzde') {
      const r = percentOf(a, b);
      text = `${num(a)} × %${num(b, 2)} = ${num(r)}`;
      out.append(el('div', { class: 'cards' }, card(t('yuzde.r_percent'), num(r), true)));
    } else {
      const r = changeRate(a, b);
      text = `${num(a)} → ${num(b)}: ${r >= 0 ? '+' : '−'}${pct(Math.abs(r))} ${t(r >= 0 ? 'yuzde.up' : 'yuzde.down')}`;
      out.append(el('div', { class: 'cards' }, card(t('yuzde.r_change'), (r >= 0 ? '+' : '−') + pct(Math.abs(r)), true),
        card(t('yuzde.r_diff'), num(b - a))));
    }
  } catch (e) { return showError(out, e.message); }
  out.append(el('p', { class: 'muted' }, text));
  if (save) writeQuery(form);
}
wire(run, () => (text ? t('yuzde.share', { text }) : t('yuzde.h1')), [...form.mod]);
