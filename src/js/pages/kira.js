import { rentRateFor, calculateRent, mergeMonths, releaseDay } from '../calc/rent.js';
import { boot, readQuery, writeQuery, parseNum, showError, setupActions, statusBadge,
  tl, pct, t, $, el, monthName } from '../ui.js';

const form = $('#calc');
const out = $('#result');
let last = null;

const { data, defaultYear } = await boot();
const months = mergeMonths(data);
const keys = Object.keys(months).sort();

// Yenileme ayı = veri ayı + 1. Seçenekler: verisi olan ilk aydan, varsayılan yılın (ör. 2027) Aralık ayına kadar.
// Oranı henüz açıklanmamış aylar "(açıklanınca)" diye gösterilir; seçilince ne zaman açıklanacağı yazar.
const renewal = (key) => { const [y, m] = key.split('-').map(Number); return m === 12 ? [y + 1, 1] : [y, m + 1]; };
const options = [];
if (keys.length) {
  let [y, m] = renewal(keys[0]);
  const lastYear = Math.max(Number(defaultYear) || 0, renewal(keys[keys.length - 1])[0]);
  while (y < lastYear || (y === lastYear && m <= 12)) {
    options.push([y, m]);
    [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
  }
}
const hasRate = ([y, m]) => rentRateFor(Object.fromEntries(keys.map((k) => [k, months[k].rate])), y, m).rate !== null;
let latest = null;
for (const opt of options.slice().reverse()) {
  const [y, m] = opt;
  const value = `${y}-${String(m).padStart(2, '0')}`;
  const ok = hasRate(opt);
  if (ok && !latest) latest = value;
  form.donem.append(el('option', { value }, ok ? `${monthName(m)} ${y}` : t('js.year_pending', { year: `${monthName(m)} ${y}` })));
}
readQuery(form);
// Varsayılan: oranı açıklanmış en son ay
if (!new URLSearchParams(location.search).get('donem') && latest) form.donem.value = latest;

function run(save = true) {
  const [y, m] = form.donem.value.split('-').map(Number);
  const { key, rate } = rentRateFor(Object.fromEntries(keys.map((k) => [k, months[k].rate])), y, m);
  const current = parseNum(form.kira.value);
  const custom = parseNum(form.oran.value);
  if (rate === null) {
    const [dy, dm] = key.split('-').map(Number);
    return showError(out, t('kira.not_yet', { month: `${monthName(m)} ${y}`, data: `${monthName(dm)} ${dy}`, date: `${releaseDay(y, m)} ${monthName(m)} ${y}` }));
  }
  if (!(current > 0)) return showError(out, t('js.err_amount'));
  let r;
  try { r = calculateRent(current, rate, custom === null || Number.isNaN(custom) ? null : custom / 100); }
  catch (e) { return showError(out, e.message); }
  last = { r, label: `${monthName(m)} ${y}` };
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' },
      el('div', { class: 'card hl' }, el('span', {}, t('kira.r_new')), el('strong', {}, tl(r.newRent))),
      el('div', { class: 'card' }, el('span', {}, t('kira.r_increase')), el('strong', {}, tl(r.increase))),
      el('div', { class: 'card' }, el('span', {}, t('kira.r_rate', { month: last.label })), el('strong', {}, pct(r.maxRate)))),
    months[key].status !== 'verified' ? el('p', { class: 'note' }, t('js.announced_note')) : '',
    r.overCap ? el('p', { class: 'error' }, t('kira.over_cap', { rate: pct(r.maxRate) })) : '',
  );
}

function renderTable() {
  const rows = keys.slice().reverse().map((k) => {
    const [ry, rm] = renewal(k);
    const [dy, dm] = k.split('-').map(Number);
    const src = months[k].sources.map((s, i) => [i ? ', ' : '', el('a', { href: s.url, rel: 'nofollow noopener', target: '_blank' }, s.name)]);
    return el('tr', {}, el('th', { scope: 'row' }, `${monthName(rm)} ${ry}`), el('td', { class: 'num strong' }, pct(months[k].rate)),
      el('td', {}, `${monthName(dm)} ${dy}`), el('td', {}, statusBadge(months[k].status)), el('td', { class: 'src' }, src.length ? src : '–'));
  });
  $('#params').append(el('div', { class: 'table-wrap' }, el('table', { class: 'params' },
    el('thead', {}, el('tr', {}, ...['renewal', 'rate', 'data', 'status', 'sources'].map((c) => el('th', { scope: 'col' }, t('kira.col_' + c))))),
    el('tbody', {}, rows))));
  const latest = keys[keys.length - 1];
  if (latest) {
    const [ry, rm] = renewal(latest);
    $('#example').textContent = t('kira.example', { month: `${monthName(rm)} ${ry}`, rate: pct(months[latest].rate),
      increase: tl(Math.round(20000 * months[latest].rate * 100) / 100), rent: tl(Math.round(20000 * (1 + months[latest].rate) * 100) / 100) });
  }
}

setupActions(() => (last ? t('kira.share', { month: last.label, rate: pct(last.r.maxRate), rent: tl(last.r.newRent) }) : t('kira.h1')));
form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
form.donem.addEventListener('change', () => run());
renderTable();
run(false);
