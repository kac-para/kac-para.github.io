import { calculateCardMinimum } from '../calc/finance.js';
import { boot, getSection, renderParams, latestUsable, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, pct, t, $, el } from '../ui.js';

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
readQuery(form);
const KEYS = ['card_min_limit_low', 'card_min_limit_mid', 'card_min_rate_low', 'card_min_rate_mid', 'card_min_rate_high'];
// En son açıklanmış oranlar (yeni karar gelene kadar geçerlidir)
const found = Object.fromEntries(KEYS.map((k) => [k, latestUsable(data, 'cards', k)]));
const ok = KEYS.every((k) => found[k]);
const tiers = ok ? [
  { upTo: found.card_min_limit_low.value, rate: found.card_min_rate_low.value },
  { upTo: found.card_min_limit_mid.value, rate: found.card_min_rate_mid.value },
  { upTo: null, rate: found.card_min_rate_high.value }] : null;
if (ok) renderParams($('#params'), getSection(data, found.card_min_rate_low.year, 'cards'), KEYS);

function run(save = true) {
  if (!tiers) return showError(out, t('kart.no_data'));
  let r;
  try { r = calculateCardMinimum({ limit: v(form.limit), debt: v(form.borc), tiers }); }
  catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('kart.r_min'), tl(r.minimum), true), card(t('kart.r_rate'), pct(r.rate)), card(t('kart.r_rest'), tl(r.remaining))),
    table([row(t('kart.l_rate'), pct(r.rate)), row(t('kart.l_min'), tl(r.minimum))], row(t('kart.l_rest'), tl(r.remaining))),
    el('p', { class: 'note' }, t('kart.rest_note', { rest: tl(r.remaining) })),
    el('p', { class: 'muted' }, t('kart.bank_note')),
  );
  const ex = calculateCardMinimum({ limit: 150000, debt: 30000, tiers });
  $('#example').textContent = t('kart.example', { rate: pct(ex.rate), min: tl(ex.minimum) });
}
wire(run, () => (last ? t('kart.share', { min: tl(last.minimum), rate: pct(last.rate) }) : t('kart.h1')));
