import { calculateCourier } from '../calc/courier.js';
import { boot, getSection, setupYears, renderParams, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, num, t, $, el } from '../ui.js';

const PARAM_KEYS = ['fuel_price_gasoline_istanbul', 'fuel_price_diesel_istanbul', 'bagkur_monthly_premium_min',
  'esnaf_exemption_annual_limit', 'esnaf_exemption_withholding_rate'];
const form = $('#calc');
const out = $('#result');
let last = null;

const { data, defaultYear } = await boot();
readQuery(form);
setupYears(data, form.yil, 'courier', ['fuel_price_gasoline_istanbul'], defaultYear);

function run(save = true) {
  const s = getSection(data, form.yil.value, 'courier');
  renderParams($('#params'), s, PARAM_KEYS, {
    fuel_price_gasoline_istanbul: (v) => tl(v) + ' / L', fuel_price_diesel_istanbul: (v) => tl(v) + ' / L',
  });
  const p = s.values;
  const fuelKey = form.yakit.value === 'dizel' ? 'fuel_price_diesel_istanbul' : 'fuel_price_gasoline_istanbul';
  form.yakit_fiyat.placeholder = typeof p[fuelKey] === 'number' ? num(p[fuelKey]) : '';
  form.bagkur.placeholder = typeof p.bagkur_monthly_premium_min === 'number' ? num(p.bagkur_monthly_premium_min) : '';
  const v = (f) => { const n = parseNum(f.value); return n === null || Number.isNaN(n) ? null : n; };
  const fuelPrice = v(form.yakit_fiyat) ?? p[fuelKey];
  const bagkur = form.bagkur_var.checked ? (v(form.bagkur) ?? p.bagkur_monthly_premium_min ?? 0) : 0;
  let r;
  try {
    r = calculateCourier({
      packages: v(form.paket), perPackage: v(form.paket_ucret),
      packages2: v(form.paket2), perPackage2: v(form.paket2_ucret), packages3: v(form.paket3), perPackage3: v(form.paket3_ucret),
      hours: v(form.saat), km: v(form.km), perKm: v(form.km_ucret), tips: v(form.ek),
      commissionRate: (v(form.komisyon) || 0) / 100, consumption: v(form.tuketim), fuelPrice,
      maintenance: v(form.gider), bagkur, taxRate: (v(form.vergi) || 0) / 100,
    });
  } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  const line = (k, val, minus = true) => el('tr', {}, el('th', { scope: 'row' }, t('kurye.' + k)), el('td', { class: 'num' }, (minus && val ? '− ' : '') + tl(val)));
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' },
      el('div', { class: 'card hl' }, el('span', {}, t('kurye.r_net')), el('strong', {}, tl(r.net))),
      el('div', { class: 'card' }, el('span', {}, t('kurye.r_per_hour')), el('strong', {}, tl(r.perHour))),
      el('div', { class: 'card' }, el('span', {}, t('kurye.r_per_package')), el('strong', {}, tl(r.perPackage))),
      el('div', { class: 'card' }, el('span', {}, t('kurye.r_yearly')), el('strong', {}, tl(r.yearly)))),
    el('div', { class: 'table-wrap' }, el('table', { class: 'months' }, el('tbody', {},
      ...(r.tiers.second.count || r.tiers.third.count ? ['first', 'second', 'third'].map((k, ix) =>
        el('tr', {}, el('th', { scope: 'row' }, t('kurye.l_tier', { no: ix + 1, n: num(r.tiers[k].count, 0), price: tl(r.tiers[k].price) })),
          el('td', { class: 'num' }, tl(r.tiers[k].amount)))) : []),
      line('l_gross', r.gross, false), line('l_commission', r.commission), line('l_tax', r.tax),
      el('tr', {}, el('th', { scope: 'row' }, t('kurye.l_fuel', { litres: num(r.fuelLitres) })), el('td', { class: 'num' }, (r.fuel ? '− ' : '') + tl(r.fuel))),
      line('l_maintenance', r.maintenance), line('l_bagkur', r.bagkur)),
    el('tfoot', {}, line('r_net', r.net, false)))),
    r.grossPerHour !== null ? el('p', { class: 'muted' }, t('kurye.hour_note', { gross: tl(r.grossPerHour), net: tl(r.perHour) })) : '',
    el('p', { class: 'muted' }, t('kurye.tax_note')),
  );
  if (typeof p.fuel_price_gasoline_istanbul === 'number') {
    const ex = calculateCourier({ packages: 600, perPackage: 120, km: 3000, consumption: 2.5,
      fuelPrice: p.fuel_price_gasoline_istanbul, maintenance: 3000, bagkur: p.bagkur_monthly_premium_min || 0 });
    $('#example').textContent = t('kurye.example', { price: tl(p.fuel_price_gasoline_istanbul), fuel: tl(ex.fuel),
      bagkur: tl(p.bagkur_monthly_premium_min || 0), net: tl(ex.net) });
  }
}

setupActions(() => (last ? t('kurye.share', { net: tl(last.net), gross: tl(last.gross) }) : t('kurye.h1')));
form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const f of [form.yil, form.yakit, form.bagkur_var]) f.addEventListener('change', () => run());
run(false);
