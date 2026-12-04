import { calculateAge } from '../calc/work.js';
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
if (readQuery(form) !== 'url' || !form.tarih.value) form.tarih.value = todayIso();
renderLaw($('#params'), t('yas.law'));
$('#example').textContent = t('yas.example');
const ageText = (r) => t('yas.age_val', { y: r.years, m: r.months, d: r.days });
function run(save = true) {
  if (!form.dogum.value || !form.tarih.value) return showError(out, t('js.err_dates'));
  let r;
  try { r = calculateAge(form.dogum.value, form.tarih.value); } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('yas.r_age'), ageText(r), true), card(t('yas.r_days'), num(r.totalDays, 0)),
      card(t('yas.r_next'), t('yas.next_val', { n: r.nextBirthdayDays }))),
    r.nextBirthdayDays === 0 ? el('p', { class: 'note' }, t('yas.today')) : '',
    table([row(t('yas.l_months'), num(r.totalMonths, 0)), row(t('yas.l_weeks'), num(Math.floor(r.totalDays / 7), 0))]),
  );
}
wire(run, () => (last ? t('yas.share', { age: ageText(last) }) : t('yas.h1')));
