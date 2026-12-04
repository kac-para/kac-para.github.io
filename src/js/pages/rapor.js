import { calculateSickPay } from '../calc/work.js';
import { boot, getSection, setupYears, renderParams, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, num, t, $, el } from '../ui.js';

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

const { data, defaultYear } = await boot();
readQuery(form);
const REQ = ['minimum_wage_gross_monthly', 'sgk_ceiling_monthly'];
setupYears(data, form.yil, 'salary', REQ, defaultYear);
const type = () => form.tur.value || 'hastalik';

function run(save = true) {
  const tp = type();
  $('#sick-fields').hidden = tp === 'analik';
  $('#birth-fields').hidden = tp !== 'analik';
  form.yatarak.closest('label').hidden = tp === 'analik';
  const s = getSection(data, form.yil.value, 'salary');
  renderParams($('#params'), s, REQ);
  const mw = s.values.minimum_wage_gross_monthly, ceil = s.values.sgk_ceiling_monthly;
  if (!mw || !ceil) return showError(out, t('rapor.no_data'));
  let r;
  try {
    r = calculateSickPay({ type: tp, earnings: v(form.kazanc), premiumDays: v(form.prim), reportDays: v(form.gun),
      inpatient: form.yatarak.checked, multiple: form.cogul.checked, minWageGross: mw, ceilingMonthly: ceil });
  } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  if (!r.eligible) { out.append(el('p', { class: 'note' }, t('rapor.not_eligible'))); return; }
  const ratio = tp === 'analik' ? t('rapor.ratio_birth') : r.ratio === 0.5 ? t('rapor.ratio_in') : t('rapor.ratio_out');
  const notes = [];
  if (r.limited) notes.push(t('rapor.limited', { cap: tl(r.floor * 2) }));
  else if (r.raw < r.floor) notes.push(t('rapor.floored', { floor: tl(r.floor) }));
  else if (r.raw > r.ceil) notes.push(t('rapor.ceiled', { ceil: tl(r.ceil) }));
  if (tp === 'hastalik') notes.push(t('rapor.waiting'));
  if (tp === 'analik') notes.push(t('rapor.birth_note', { weeks: r.reportDays / 7 }));
  out.append(
    el('div', { class: 'cards' },
      card(t('rapor.r_total'), tl(r.total), true),
      card(t('rapor.r_daily'), tl(r.dailyPay)),
      card(t('rapor.r_days'), t('rapor.days_val', { paid: r.paidDays, report: r.reportDays }))),
    ...notes.map((n) => el('p', { class: 'note' }, n)),
    table([row(t('rapor.l_raw'), tl(r.raw)), row(t('rapor.l_daily'), tl(r.daily)), row(t('rapor.l_ratio'), ratio),
      row(t('rapor.l_daily_pay'), tl(r.dailyPay)), row(t('rapor.l_days'), num(r.paidDays, 0))], row(t('rapor.r_total'), tl(r.total))),
    el('p', { class: 'muted' }, t('rapor.pay_note')),
    s.announced.includes('minimum_wage_gross_monthly') ? el('p', { class: 'muted' }, t('js.announced_note')) : '',
  );
  const ex = calculateSickPay({ type: 'hastalik', earnings: mw * 12, premiumDays: 360, reportDays: 10, minWageGross: mw, ceilingMonthly: ceil });
  $('#example').textContent = t('rapor.example', { year: form.yil.value, floor: tl(ex.floor), ceil: tl(ex.ceil), sick: tl(ex.total) });
}
wire(run, () => (last && last.eligible ? t('rapor.share', { total: tl(last.total), days: last.paidDays }) : t('rapor.h1')),
  [form.yil, ...form.tur, form.yatarak, form.cogul]);
