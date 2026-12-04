import { calculateOvertime } from '../calc/work.js';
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

const { data, defaultYear } = await boot();
readQuery(form);
setupYears(data, form.yil, 'salary', ['sgk_employee_rate', 'unemployment_employee_rate', 'stamp_tax_rate'], defaultYear);

function run(save = true) {
  const s = getSection(data, form.yil.value, 'salary');
  const p = s.values;
  renderParams($('#params'), s, ['sgk_employee_rate', 'unemployment_employee_rate', 'stamp_tax_rate']);
  const gross = v(form.brut);
  if (!(gross > 0)) return showError(out, t('js.err_amount'));
  const taxRate = Number(form.vergi.value) / 100;
  let r;
  try {
    r = calculateOvertime({ grossWage: gross, hours50: v(form.saat50), hours25: v(form.saat25), holidayDays: v(form.bayram),
      sgkRate: p.sgk_employee_rate, unemploymentRate: p.unemployment_employee_rate, taxRate, stampRate: p.stamp_tax_rate });
  } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  const rows = [row(t('mesai.l_hourly'), tl(r.hourly))];
  if (r.overtime) rows.push(row(t('mesai.l_ot', { h: String(v(form.saat50)).replace('.', ','), rate: tl(r.hourly * 1.5) }), tl(r.overtime)));
  if (r.extended) rows.push(row(t('mesai.l_ext', { h: String(v(form.saat25)).replace('.', ','), rate: tl(r.hourly * 1.25) }), tl(r.extended)));
  if (r.holiday) rows.push(row(t('mesai.l_hol', { d: num(v(form.bayram), 0), rate: tl(r.daily) }), tl(r.holiday)));
  rows.push(row(t('mesai.r_total'), tl(r.gross)),
    row(t('mesai.l_sgk', { rate: pct(p.sgk_employee_rate + p.unemployment_employee_rate) }), tl(r.sgk), true),
    row(t('mesai.l_tax', { rate: pct(taxRate) }), tl(r.tax), true),
    row(t('mesai.l_stamp', { rate: pct(p.stamp_tax_rate) }), tl(r.stamp), true));
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('mesai.r_net'), tl(r.net), true), card(t('mesai.r_total'), tl(r.gross)), card(t('mesai.r_hourly'), tl(r.hourly))),
    table(rows, row(t('mesai.r_net'), tl(r.net))),
    el('p', { class: 'muted' }, t('mesai.ceiling_note')),
  );
  $('#example').textContent = t('mesai.example');
}
wire(run, () => (last ? t('mesai.share', { gross: tl(last.gross), net: tl(last.net) }) : t('mesai.h1')), [form.yil, form.vergi]);
