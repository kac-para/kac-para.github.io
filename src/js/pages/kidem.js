import { calculateSeverance, ceilingKeyFor } from '../calc/severance.js';
import { USABLE } from '../params.js';
import { boot, getSection, renderParams, setupActions, readQuery, writeQuery, parseNum,
  showError, tl, pct, date, t, $, el } from '../ui.js';

const form = $('#calc');
const out = $('#result');
let last = null;

const { data } = await boot();
readQuery(form);
const iso = (d) => d.toISOString().slice(0, 10);
if (!form.cikis.value) form.cikis.value = iso(new Date());
const years = Object.keys(data.years).sort();

/** Tavan ve damga vergisi oranı: çıkış tarihinin yılından, yalnızca açıklanmış/doğrulanmış değerler. */
function paramsFor(endIso) {
  const year = endIso.slice(0, 4);
  if (!data.years[year]?.severance) return { year, missing: true };
  const sev = getSection(data, year, 'severance');
  const sal = getSection(data, year, 'salary');
  const key = ceilingKeyFor(endIso);
  const ok = (s, k) => (USABLE.includes(s.entries[k]?.status) && typeof s.values[k] === 'number' ? s.values[k] : null);
  return {
    year, key, ceiling: ok(sev, key), stampRate: ok(sal, 'stamp_tax_rate'),
    section: { entries: { ...sev.entries, stamp_tax_rate: sal.entries.stamp_tax_rate } },
  };
}

function duration(s) {
  return [s.years && t('kidem.d_years', { n: s.years }), s.months && t('kidem.d_months', { n: s.months }),
    s.days && t('kidem.d_days', { n: s.days })].filter(Boolean).join(' ') || t('kidem.d_days', { n: 0 });
}

function run(save = true) {
  const start = form.giris.value, end = form.cikis.value;
  if (!start || !end) return showError(out, t('kidem.err_dates'));
  const p = paramsFor(end);
  if (p.missing) {
    $('#params').innerHTML = '';
    return showError(out, t('kidem.err_year', { first: years[0], last: years[years.length - 1] }));
  }
  renderParams($('#params'), p.section, ['severance_ceiling_jan', 'severance_ceiling_jul', 'stamp_tax_rate']);
  if (p.ceiling === null) return showError(out, t('kidem.err_ceiling', { date: date(end) }));
  const v = (f) => { const n = parseNum(f.value); return n === null || Number.isNaN(n) ? null : n; };
  const grossWage = v(form.brut);
  if (!(grossWage > 0)) return showError(out, t('js.err_amount'));
  let r;
  try {
    r = calculateSeverance({ start, end, grossWage, extras: v(form.ek), ceiling: p.ceiling, stampRate: p.stampRate || 0,
      notice: form.ihbar.checked, noticeTaxRate: Number(form.ihbar_vergi.value) / 100 });
  } catch (e) { return showError(out, e.message); }
  last = r;
  if (save) writeQuery(form);
  const row = (label, val, minus = false) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', { class: 'num' }, (minus && val ? '− ' : '') + tl(val)));
  const rows = [
    row(t('kidem.l_base'), r.base),
    row(t('kidem.l_ceiling', { period: t(p.key === 'severance_ceiling_jan' ? 'kidem.jan' : 'kidem.jul'), year: p.year }), p.ceiling),
    row(t('kidem.l_used'), r.cappedBase),
    row(t('kidem.l_gross', { duration: duration(r.service) }), r.severance.gross),
    row(t('kidem.l_stamp', { rate: pct(p.stampRate) }), r.severance.stamp, true),
  ];
  if (r.notice) {
    rows.push(
      row(t('kidem.l_notice_gross', { weeks: r.notice.weeks }), r.notice.gross),
      row(t('kidem.l_notice_tax', { rate: pct(Number(form.ihbar_vergi.value) / 100) }), r.notice.tax, true),
      row(t('kidem.l_notice_stamp'), r.notice.stamp, true),
    );
  }
  out.innerHTML = '';
  out.append(
    el('div', { class: 'cards' },
      el('div', { class: 'card hl' }, el('span', {}, t('kidem.r_net')), el('strong', {}, tl(r.severance.net))),
      el('div', { class: 'card' }, el('span', {}, t('kidem.r_gross')), el('strong', {}, tl(r.severance.gross))),
      el('div', { class: 'card' }, el('span', {}, t('kidem.r_service')), el('strong', {}, duration(r.service))),
      r.notice ? el('div', { class: 'card' }, el('span', {}, t('kidem.r_notice_net', { weeks: r.notice.weeks })), el('strong', {}, tl(r.notice.net))) : '',
      r.notice ? el('div', { class: 'card' }, el('span', {}, t('kidem.r_total')), el('strong', {}, tl(r.totalNet))) : ''),
    !r.eligible ? el('p', { class: 'note' }, t('kidem.not_eligible')) : '',
    r.capped ? el('p', { class: 'note' }, t('kidem.capped', { ceiling: tl(p.ceiling) })) : '',
    el('div', { class: 'table-wrap' }, el('table', { class: 'months' }, el('tbody', {}, rows),
      el('tfoot', {}, row(t('kidem.r_total'), r.totalNet)))),
    p.section.entries[p.key]?.status !== 'verified' ? el('p', { class: 'muted' }, t('js.announced_note')) : '',
  );
}

// Örnek: en son açıklanan tavanla 5 yıl çalışmış, 40.000 TL brüt alan biri
const latest = [...years].reverse().flatMap((y) => ['jul', 'jan'].map((h) => ({ y, h, e: data.years[y]?.severance?.['severance_ceiling_' + h] })))
  .find((x) => x.e && USABLE.includes(x.e.status) && typeof x.e.value === 'number');
if (latest) {
  const end = `${latest.y}-${latest.h === 'jan' ? '06-30' : '12-31'}`;
  const start = `${Number(latest.y) - 5}-${latest.h === 'jan' ? '07-01' : '01-01'}`;
  const p = paramsFor(end);
  const ex = calculateSeverance({ start, end, grossWage: 40000, ceiling: p.ceiling, stampRate: p.stampRate || 0 });
  $('#example').textContent = t('kidem.example', { ceiling: tl(p.ceiling), period: t('kidem.' + latest.h) + ' ' + latest.y,
    gross: tl(ex.severance.gross), stamp: tl(ex.severance.stamp), net: tl(ex.severance.net) });
}

setupActions(() => (last ? t('kidem.share', { net: tl(last.totalNet), service: duration(last.service) }) : t('kidem.h1')));
form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const f of [form.ihbar, form.ihbar_vergi, form.giris, form.cikis]) f.addEventListener('change', () => run());
run(false);
