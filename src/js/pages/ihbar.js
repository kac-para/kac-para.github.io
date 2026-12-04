import { calculateNotice } from '../calc/work.js';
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
if (readQuery(form) !== 'url' && !form.cikis.value) form.cikis.value = todayIso();
if (!form.cikis.value) form.cikis.value = todayIso();

const stampFor = (endIso) => {
  const y = endIso.slice(0, 4);
  const sec = data.years[y]?.salary ? getSection(data, y, 'salary') : null;
  if (sec && typeof sec.values.stamp_tax_rate === 'number') return { sec, rate: sec.values.stamp_tax_rate };
  const l = latestUsable(data, 'salary', 'stamp_tax_rate');
  return { sec: getSection(data, l.year, 'salary'), rate: l.value };
};
const dur = (s) => [s.years && t('js.d_years', { n: s.years }), s.months && t('js.d_months', { n: s.months }),
  s.days && t('js.d_days', { n: s.days })].filter(Boolean).join(' ') || t('js.d_days', { n: 0 });

function run(save = true) {
  if (!form.giris.value || !form.cikis.value) return showError(out, t('js.err_dates'));
  const st = stampFor(form.cikis.value);
  renderParams($('#params'), st.sec, ['stamp_tax_rate']);
  const gross = v(form.brut);
  if (!(gross > 0)) return showError(out, t('js.err_amount'));
  const taxRate = Number(form.vergi.value) / 100;
  let r;
  try { r = calculateNotice({ start: form.giris.value, end: form.cikis.value, grossWage: gross, extras: v(form.ek), taxRate, stampRate: st.rate }); }
  catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' },
      card(t('ihbar.r_net'), tl(r.net), true),
      card(t('ihbar.r_weeks'), t('ihbar.weeks_val', { weeks: r.weeks, days: r.days })),
      card(t('ihbar.r_service'), dur(r.service))),
    table([row(t('ihbar.l_base'), tl(r.base)), row(t('ihbar.l_gross', { days: r.days }), tl(r.gross)),
      row(t('ihbar.l_tax', { rate: pct(taxRate) }), tl(r.tax), true), row(t('ihbar.l_stamp', { rate: pct(st.rate) }), tl(r.stamp), true)],
    row(t('ihbar.r_net'), tl(r.net))),
  );
  const ex = calculateNotice({ start: '2021-01-01', end: '2024-12-31', grossWage: 40000, taxRate: 0.15, stampRate: st.rate });
  $('#example').textContent = t('ihbar.example', { net: tl(ex.net) });
}
wire(run, () => (last ? t('ihbar.share', { weeks: last.weeks, net: tl(last.net) }) : t('ihbar.h1')), [form.vergi, form.giris, form.cikis]);
