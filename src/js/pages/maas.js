import { calculateSalaryYear, REQUIRED_EMPLOYEE, REQUIRED_EMPLOYER } from '../calc/salary.js';
import { boot, getSection, setupYears, renderParams, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, pct, num, t, $, el, monthName } from '../ui.js';

const PARAM_KEYS = ['minimum_wage_gross_monthly', 'minimum_wage_net_monthly', 'sgk_employee_rate', 'unemployment_employee_rate',
  'sgk_ceiling_monthly', 'stamp_tax_rate', 'income_tax_brackets_wage', 'sgk_employer_rate', 'sgk_employer_incentive_rate',
  'unemployment_employer_rate'];
const bracketsText = (b) => b.map((x, i) => (x.up_to === null
  ? t('js.bracket_last', { rate: pct(x.rate) })
  : t('js.bracket', { upto: num(x.up_to, 0), rate: pct(x.rate) }))).join(' · ');

const form = $('#calc');
const out = $('#result');
let last = null;

const { data, defaultYear } = await boot();
readQuery(form);
setupYears(data, form.yil, 'salary', REQUIRED_EMPLOYEE, defaultYear);

function params() { return getSection(data, form.yil.value, 'salary'); }

function run(save = true) {
  const s = params();
  const basis = form.tur.value === 'net' ? 'net' : 'gross';
  if (!form.tutar.value) {
    const mw = basis === 'net' ? s.values.minimum_wage_net_monthly : s.values.minimum_wage_gross_monthly;
    if (typeof mw === 'number') form.tutar.value = num(mw);
  }
  const amount = parseNum(form.tutar.value);
  renderParams($('#params'), s, PARAM_KEYS, { income_tax_brackets_wage: bracketsText });
  if (!(amount > 0)) return showError(out, t('js.err_amount'));
  let r;
  try { r = calculateSalaryYear(s.values, { basis, amounts: amount, applyIncentive: form.tesvik.checked }); }
  catch (e) { return showError(out, e.message); }
  last = { r, s, basis, amount };
  if (save) writeQuery(form);

  const m1 = r.months[0];
  const cards = el('div', { class: 'cards' },
    el('div', { class: 'card hl' }, el('span', {}, t('maas.r_net')), el('strong', {}, tl(m1.net))),
    el('div', { class: 'card' }, el('span', {}, t('maas.r_gross')), el('strong', {}, tl(m1.gross))),
    el('div', { class: 'card' }, el('span', {}, t('maas.r_year_net')), el('strong', {}, tl(r.totals.net))),
    el('div', { class: 'card' }, el('span', {}, t('maas.r_cost')), el('strong', {}, m1.employerCost === null ? '–' : tl(m1.employerCost))));

  const rows = r.months.map((m) => el('tr', {},
    el('th', { scope: 'row' }, monthName(m.month)),
    el('td', { class: 'num' }, num(m.gross)),
    el('td', { class: 'num' }, num(m.sgkEmployee + m.unemploymentEmployee)),
    el('td', { class: 'num' }, num(m.incomeTax)),
    el('td', { class: 'num' }, num(m.stampTax)),
    el('td', { class: 'num strong' }, num(m.net)),
    el('td', { class: 'num' }, pct(m.bracketRate)),
    el('td', { class: 'num' }, m.employerCost === null ? '–' : num(m.employerCost))));
  const T = r.totals;
  const table = el('div', { class: 'table-wrap' }, el('table', { class: 'months' },
    el('caption', {}, t('maas.table_caption', { year: form.yil.value })),
    el('thead', {}, el('tr', {}, ...['month', 'gross', 'sgk', 'income_tax', 'stamp', 'net', 'bracket', 'cost'].map((k) => el('th', { scope: 'col' }, t('maas.col_' + k))))),
    el('tbody', {}, rows),
    el('tfoot', {}, el('tr', {}, el('th', { scope: 'row' }, t('maas.total')), el('td', { class: 'num' }, num(T.gross)),
      el('td', { class: 'num' }, num(T.sgkEmployee + T.unemploymentEmployee)), el('td', { class: 'num' }, num(T.incomeTax)),
      el('td', { class: 'num' }, num(T.stampTax)), el('td', { class: 'num strong' }, num(T.net)), el('td', {}, ''),
      el('td', { class: 'num' }, T.employerCost === null ? '–' : num(T.employerCost))))));

  const notes = [];
  if (s.announced.length) notes.push(el('p', { class: 'note' }, t('js.announced_note')));
  if (r.employerMissing.length) notes.push(el('p', { class: 'note' }, t('maas.employer_missing')));
  if (m1.incomeTaxExemption > 0) notes.push(el('p', { class: 'muted' }, t('maas.exemption_note', { amount: tl(m1.incomeTaxExemption) })));
  out.innerHTML = '';
  out.append(cards, ...notes, table);
  renderExample(s);
}

function renderExample(s) {
  const mw = s.values.minimum_wage_gross_monthly;
  const box = $('#example');
  try {
    const r = calculateSalaryYear(s.values, { basis: 'gross', amounts: mw }).months[0];
    box.textContent = t('maas.example', {
      year: form.yil.value, gross: tl(mw), sgk: tl(r.sgkEmployee), unemp: tl(r.unemploymentEmployee),
      tax: tl(r.incomeTax), stamp: tl(r.stampTax), net: tl(r.net),
    });
  } catch { box.textContent = t('js.not_announced'); }
}

setupActions(() => (last ? t('maas.share', { gross: tl(last.r.months[0].gross), net: tl(last.r.months[0].net), year: form.yil.value }) : t('maas.h1')));
form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
form.yil.addEventListener('change', () => { form.tutar.value = ''; run(); });
for (const r of form.tur) r.addEventListener('change', () => { form.tutar.value = ''; run(); });
form.tesvik.addEventListener('change', () => run());
run(false);
