import { calculateFuel } from '../calc/finance.js';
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
readQuery(form);
const gas = latestUsable(data, 'courier', 'fuel_price_gasoline_istanbul');
const dsl = latestUsable(data, 'courier', 'fuel_price_diesel_istanbul');
if (gas) renderParams($('#params'), getSection(data, gas.year, 'courier'), ['fuel_price_gasoline_istanbul', 'fuel_price_diesel_istanbul'], {
  fuel_price_gasoline_istanbul: (x) => tl(x) + ' / L', fuel_price_diesel_istanbul: (x) => tl(x) + ' / L' });
function run(save = true) {
  const auto = form.yakit.value === 'benzin' ? gas : form.yakit.value === 'dizel' ? dsl : null;
  form.fiyat.placeholder = auto ? num(auto.value) : '';
  const price = v(form.fiyat) ?? auto?.value ?? null;
  if (price === null) return showError(out, t('yakit.price_need'));
  let r;
  try { r = calculateFuel({ km: v(form.km), consumption: v(form.tuketim), price, people: v(form.kisi) }); }
  catch (e) { return showError(out, e.message); }
  last = { ...r, km: v(form.km) };
  if (save) writeQuery(form);
  const people = v(form.kisi) > 1;
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' }, card(t('yakit.r_cost'), tl(r.cost), true), card(t('yakit.r_round'), tl(r.roundTrip)),
      people ? card(t('yakit.r_person'), tl(r.perPerson)) : ''),
    table([row(t('yakit.l_litres'), num(r.litres) + ' L'), row(t('yakit.l_price'), tl(price) + ' / L'), row(t('yakit.l_perkm'), tl(r.perKm))],
      row(t('yakit.r_cost'), tl(r.cost))),
  );
  if (gas) $('#example').textContent = t('yakit.example', { price: tl(gas.value), cost: tl(calculateFuel({ km: 450, consumption: 6, price: gas.value }).cost) });
}
wire(run, () => (last ? t('yakit.share', { km: num(last.km, 0), cost: tl(last.cost) }) : t('yakit.h1')), [form.yakit]);
