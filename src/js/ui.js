// Hesaplama sayfalarının ortak yardımcıları: metinler, sayı biçimi, yıl seçimi,
// kullanılan oranlar tablosu, WhatsApp paylaşımı ve yazdırma.
import { loadParameters, getSection, USABLE } from './params.js';
import * as saved from './saved.js';

const I18N = JSON.parse(document.getElementById('i18n')?.textContent || '{}');

/** Çeviri: t('js.calc') ; {ad} yer tutucuları doldurulur. */
export function t(key, vars = {}) {
  const s = I18N[key];
  if (s === undefined) return key;
  return String(s).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
}

const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
export const tl = (v) => (v === null || v === undefined ? '–' : nf2.format(v) + ' TL');
export const num = (v, d = 2) => (v === null || v === undefined ? '–' : (d === 0 ? nf0 : nf2).format(v));
export function pct(rate) {
  if (rate === null || rate === undefined) return '–';
  const p = Math.round(rate * 1e6) / 1e4;
  return '%' + new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(p);
}
export function date(iso) {
  if (!iso) return '–';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d));
}
export const monthName = (m) => new Intl.DateTimeFormat('tr-TR', { month: 'long' }).format(new Date(2000, m - 1, 1));

/** "33.030,50" veya "33030.5" → 33030.5 ; boşsa null. */
export function parseNum(s) {
  if (s === null || s === undefined) return null;
  let v = String(s).trim().replace(/\s|TL|₺|%/gi, '');
  if (!v) return null;
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined) e.append(c instanceof Node ? c : String(c));
  return e;
}

/** URL sorgusundan (?yil=2026&tutar=...) alanları doldurur; hesaplanınca URL'yi günceller. */
export function readQuery(form) {
  // Adreste rakam yoksa bu cihazda bu sayfada yapılan son hesaplamanın rakamları geri gelir
  const last = location.search ? null : saved.getLast(location.pathname);
  const q = new URLSearchParams(location.search || last || '');
  for (const [k, v] of q) {
    const f = form.elements.namedItem(k);
    if (!f) continue;
    if (f.type === 'checkbox') f.checked = v === '1';
    else if (f instanceof RadioNodeList) { for (const r of f) r.checked = r.value === v; }
    else f.value = v;
  }
  if (!q.toString()) return null;
  return location.search ? 'url' : 'last';
}

/** Bugünün tarihi (YYYY-MM-DD, yerel saat). */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Oran içermeyen araçlar için "kullanılan oranlar" bölümüne açıklama yazar. */
export function renderLaw(container, text) {
  container.innerHTML = '';
  container.append(el('p', {}, text));
}

/** Bir anahtarın en son açıklanmış (kullanılabilir) değerini, yeniden eskiye yıllara bakarak bulur. */
export function latestUsable(data, section, key) {
  for (const y of Object.keys(data.years).sort().reverse()) {
    const e = data.years[y]?.[section]?.[key];
    if (e && USABLE.includes(e.status) && e.value !== null && e.value !== undefined) return { year: y, entry: e, value: e.value };
  }
  return null;
}
export function writeQuery(form) {
  const q = new URLSearchParams();
  for (const f of form.elements) {
    if (!f.name || f.type === 'submit' || f.type === 'button') continue;
    if (f.type === 'checkbox') { if (f.checked) q.set(f.name, '1'); }
    else if (f.type === 'radio') { if (f.checked) q.set(f.name, f.value); }
    else if (f.value !== '') q.set(f.name, f.value);
  }
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
  saved.setLast(location.pathname, q.toString());
}

/** Yıl seçimi: zorunlu parametreleri hazır olan yıllar seçilebilir. */
export function setupYears(data, select, section, required, defaultYear) {
  const years = Object.keys(data.years).sort();
  const ready = (y) => {
    const s = getSection(data, y, section);
    return required.every((k) => s.values[k] !== null && s.values[k] !== undefined && USABLE.includes(s.entries[k]?.status));
  };
  select.innerHTML = '';
  for (const y of years) {
    const ok = ready(y);
    select.append(el('option', { value: y, disabled: ok ? null : 'disabled' }, ok ? y : t('js.year_pending', { year: y })));
  }
  const readyYears = years.filter(ready);
  const pick = readyYears.includes(defaultYear) ? defaultYear : readyYears[readyYears.length - 1];
  if (pick && (!select.value || !readyYears.includes(select.value))) select.value = pick;
  return { years, readyYears };
}

/** Durum etiketi. */
export function statusBadge(status) {
  return el('span', { class: 'status status-' + status }, t('status.' + status));
}

/** Kullanılan oranlar tablosu: değer, durum, kaynak bağlantıları, son kontrol. */
export function renderParams(container, section, keys, format = {}) {
  container.innerHTML = '';
  const tbody = el('tbody');
  let last = null;
  for (const k of keys) {
    const e = section.entries[k];
    if (!e) continue;
    if (e.last_checked && (!last || e.last_checked > last)) last = e.last_checked;
    const f = format[k] || ((v) => (typeof v === 'number' ? (e.unit === 'rate' ? pct(v) : e.unit === 'TL' ? tl(v) : num(v)) : '–'));
    const sources = (e.sources && e.sources.length ? e.sources : (e.source_url ? [{ name: t('js.source'), url: e.source_url }] : []))
      .map((s, i) => [i ? ', ' : '', el('a', { href: s.url, rel: 'nofollow noopener', target: '_blank' }, s.name)]);
    tbody.append(el('tr', {},
      el('th', { scope: 'row' }, t('params.' + k)),
      el('td', { class: 'num' }, e.value === null ? t('js.not_announced') : f(e.value),
        e.valid_until && e.value !== null ? el('small', { class: 'muted', style: 'display:block' }, t('js.valid_until', { date: date(e.valid_until) })) : ''),
      el('td', {}, statusBadge(e.status)),
      el('td', { class: 'src' }, sources.length ? sources : '–')));
  }
  container.append(el('div', { class: 'table-wrap' }, el('table', { class: 'params' },
    el('thead', {}, el('tr', {}, el('th', {}, t('js.param')), el('th', {}, t('js.value')), el('th', {}, t('js.status')), el('th', {}, t('js.sources')))),
    tbody)));
  if (last) container.append(el('p', { class: 'muted' }, t('js.last_checked', { date: date(last) })));
}

/** Paylaş ve yazdır düğmeleri. summary() o anki sonucu tek satır metin olarak verir. */
export function setupActions(summary) {
  $('#btn-print')?.addEventListener('click', () => window.print());
  const box = $('#saved');
  const draw = () => {
    if (!box) return;
    const items = saved.list(location.pathname);
    box.hidden = items.length === 0;
    box.innerHTML = '';
    if (!items.length) return;
    box.append(el('h3', {}, t('saved.title')));
    const holder = el('div');
    box.append(holder, el('p', { class: 'muted' }, t('saved.note')));
    saved.renderList(holder, items, { t, onChange: draw });
  };
  $('#btn-save')?.addEventListener('click', () => {
    const form = $('#calc');
    if (form) writeQuery(form);
    const ok = saved.add({ path: location.pathname, url: location.pathname + location.search,
      title: document.querySelector('h1')?.textContent.trim() || '',
      text: summary().replace(new RegExp('\\s*' + t('site.name') + ' ile hesapladım:?\\s*$'), '') });
    saved.toast(ok ? t('saved.done') : t('saved.failed'));
    draw();
  });
  draw();
  $('#btn-wa')?.addEventListener('click', () => {
    const text = `${summary()}\n${location.href}`;
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  });
}

export function showError(container, msg) {
  container.innerHTML = '';
  container.append(el('p', { class: 'error', role: 'alert' }, msg));
}

/** Sayfa açılışı: veri dosyasını yükler. */
export async function boot() {
  const data = await loadParameters();
  const defaultYear = document.querySelector('meta[name="default-year"]')?.content;
  return { data, defaultYear };
}

export { getSection };
