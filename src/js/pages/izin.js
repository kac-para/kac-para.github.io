import { calculateLeave, leaveDays, calculateAge } from '../calc/work.js';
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
renderLaw($('#params'), t('izin.law'));
$('#example').textContent = t('izin.example');
const addYears = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return `${y + n}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
const dur = (s) => [s.years && t('js.d_years', { n: s.years }), s.months && t('js.d_months', { n: s.months }),
  s.days && t('js.d_days', { n: s.days })].filter(Boolean).join(' ') || t('js.d_days', { n: 0 });

function run(save = true) {
  if (!form.giris.value || !form.tarih.value) return showError(out, t('js.err_dates'));
  let r;
  try { r = calculateLeave({ start: form.giris.value, ref: form.tarih.value, birth: form.dogum.value || null, underground: form.yeralti.checked }); }
  catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  // Bir sonraki yıl dönümünde hak edilecek süre
  const nextDate = addYears(form.giris.value, r.service.years + 1);
  const nextAge = form.dogum.value ? calculateAge(form.dogum.value, nextDate).years : null;
  const nextDays = leaveDays(r.service.years + 1, nextAge, form.yeralti.checked);
  out.innerHTML = '';
  if (!r.eligible) {
    out.append(el('p', { class: 'note' }, t('izin.not_yet', { date: date(nextDate), n: nextDays })), el('div', { class: 'cards' }, card(t('izin.r_service'), dur(r.service))));
    return;
  }
  const base = leaveDays(r.service.years, null, false);
  out.append(
    el('div', { class: 'cards' },
      card(t('izin.r_days'), t('izin.days_val', { n: r.days }), true),
      card(t('izin.r_service'), dur(r.service)),
      card(t('izin.r_next'), t('izin.next_val', { date: date(nextDate), n: nextDays }))),
    r.age !== null && (r.age <= 18 || r.age >= 50) && base < 20 ? el('p', { class: 'note' }, t('izin.age_rule', { age: r.age })) : '',
  );
}
wire(run, () => (last && last.eligible ? t('izin.share', { days: last.days }) : t('izin.h1')), [form.yeralti]);
