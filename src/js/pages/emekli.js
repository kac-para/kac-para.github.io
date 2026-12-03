import { calculatePension, rateKey } from '../calc/retiree.js';
import { boot, getSection, setupYears, renderParams, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, pct, t, $, el } from '../ui.js';

const PARAM_KEYS = ['ssk_bagkur_increase_rate_jan', 'ssk_bagkur_increase_rate_jul', 'civil_servant_retiree_increase_rate_jan',
  'civil_servant_retiree_increase_rate_jul', 'minimum_pension_monthly', 'holiday_bonus_amount'];
const form = $('#calc');
const out = $('#result');
let last = null;

const { data, defaultYear } = await boot();
readQuery(form);
// Bir yıl, en az bir zam oranı açıklandıysa seçilebilir
const anyRate = (y) => PARAM_KEYS.slice(0, 4).some((k) => typeof getSection(data, y, 'retiree').values[k] === 'number');
const ready = Object.keys(data.years).filter(anyRate);
setupYears(data, form.yil, 'retiree', [], defaultYear);
for (const o of form.yil.options) { o.disabled = !ready.includes(o.value); if (o.disabled) o.textContent = t('js.year_pending', { year: o.value }); }
if (!ready.includes(form.yil.value)) form.yil.value = ready[ready.length - 1];

function run(save = true) {
  const s = getSection(data, form.yil.value, 'retiree');
  renderParams($('#params'), s, PARAM_KEYS);
  const current = parseNum(form.aylik.value);
  if (!(current > 0)) return showError(out, t('js.err_amount'));
  let r;
  try { r = calculatePension(s.values, { type: form.tur.value, period: form.donem.value, current }); }
  catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' },
      el('div', { class: 'card hl' }, el('span', {}, t('emekli.r_new')), el('strong', {}, tl(r.newPension))),
      el('div', { class: 'card' }, el('span', {}, t('emekli.r_increase')), el('strong', {}, tl(r.increase))),
      el('div', { class: 'card' }, el('span', {}, t('emekli.r_rate')), el('strong', {}, pct(r.rate))),
      el('div', { class: 'card' }, el('span', {}, t('emekli.r_bonus')), el('strong', {}, r.bonus === null ? '–' : tl(r.bonus)))),
    r.minimumApplied ? el('p', { class: 'note' }, t('emekli.min_applied', { min: tl(r.minimum), raised: tl(r.raised) })) : '',
    s.entries[rateKey(form.tur.value, form.donem.value)]?.status !== 'verified' ? el('p', { class: 'muted' }, t('js.announced_note')) : '',
  );
  const v = s.values;
  if (typeof v.ssk_bagkur_increase_rate_jul === 'number') {
    $('#example').textContent = t('emekli.example', { year: form.yil.value, rate: pct(v.ssk_bagkur_increase_rate_jul),
      result: tl(Math.round(20000 * (1 + v.ssk_bagkur_increase_rate_jul) * 100) / 100) });
  }
}

setupActions(() => (last ? t('emekli.share', { rate: pct(last.rate), pension: tl(last.newPension) }) : t('emekli.h1')));
form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const f of [form.yil, ...form.tur, ...form.donem]) f.addEventListener('change', () => run());
run(false);
