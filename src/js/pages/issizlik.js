import { calculateUnemployment } from '../calc/work.js';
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
setupYears(data, form.yil, 'salary', ['minimum_wage_gross_monthly', 'stamp_tax_rate'], defaultYear);

function run(save = true) {
  const s = getSection(data, form.yil.value, 'salary');
  renderParams($('#params'), s, ['minimum_wage_gross_monthly', 'stamp_tax_rate']);
  const avg = v(form.ort);
  if (!(avg > 0)) return showError(out, t('js.err_amount'));
  let r;
  try {
    r = calculateUnemployment({ avgGross: avg, minWageGross: s.values.minimum_wage_gross_monthly, stampRate: s.values.stamp_tax_rate,
      premiumDays: v(form.gun) || 0, continuous: form.kesintisiz.checked && form.kusursuz.checked });
  } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  if (!r.days) { out.append(el('p', { class: 'note' }, t('issizlik.not_eligible_days'))); return; }
  if (!r.eligible) { out.append(el('p', { class: 'note' }, t('issizlik.not_eligible_cond'))); return; }
  out.append(
    el('div', { class: 'cards' },
      card(t('issizlik.r_net'), tl(r.net), true),
      card(t('issizlik.r_months'), t('issizlik.months_val', { months: num(r.months, 0), days: r.days })),
      card(t('issizlik.r_total'), tl(r.totalNet))),
    r.capped ? el('p', { class: 'note' }, t('issizlik.capped', { cap: tl(r.cap) })) : '',
    table([row(t('issizlik.l_raw'), tl(r.raw)), row(t('issizlik.l_cap'), tl(r.cap)), row(t('issizlik.l_gross'), tl(r.gross)),
      row(t('issizlik.l_stamp', { rate: pct(s.values.stamp_tax_rate) }), tl(r.stamp), true)], row(t('issizlik.r_net'), tl(r.net))),
    el('p', { class: 'muted' }, t('issizlik.apply_note')),
    s.announced.includes('minimum_wage_gross_monthly') ? el('p', { class: 'muted' }, t('js.announced_note')) : '',
  );
  const mw = s.values.minimum_wage_gross_monthly;
  const hi = calculateUnemployment({ avgGross: mw * 10, minWageGross: mw, stampRate: s.values.stamp_tax_rate, premiumDays: 600 });
  const lo = calculateUnemployment({ avgGross: mw, minWageGross: mw, stampRate: s.values.stamp_tax_rate, premiumDays: 600 });
  $('#example').textContent = t('issizlik.example', { year: form.yil.value, min: tl(mw), cap: tl(hi.gross), capnet: tl(hi.net), lownet: tl(lo.net) });
}
wire(run, () => (last && last.eligible ? t('issizlik.share', { net: tl(last.net), months: num(last.months, 0) }) : t('issizlik.h1')),
  [form.yil, form.kesintisiz, form.kusursuz]);
