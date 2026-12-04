// Kayıtlı hesaplamalar ve son girilen rakamlar. Hepsi yalnızca bu cihazdaki tarayıcıda (localStorage) durur;
// hiçbir sunucuya gönderilmez.
const KEY = 'kp_saved';
const LAST = 'kp_last:';
const MAX = 40;

function read(k, fallback) {
  try { const v = localStorage.getItem(k); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
}
function write(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
}

export function list(path = null) {
  const all = read(KEY, []);
  return Array.isArray(all) ? all.filter((r) => r && r.url && (!path || r.path === path)) : [];
}

export function add(record) {
  const all = list().filter((r) => r.url !== record.url);
  all.unshift({ ...record, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: new Date().toISOString() });
  return write(KEY, all.slice(0, MAX));
}

export function remove(id) { write(KEY, list().filter((r) => r.id !== id)); }
export function clear() { try { localStorage.removeItem(KEY); } catch (e) { /* yok */ } }

/** Son hesaplamanın girdileri (sayfa adresine göre). */
export function getLast(path) { const q = read(LAST + path, null); return typeof q === 'string' ? q : null; }
export function setLast(path, query) { write(LAST + path, query); }

/** Kayıt listesini çizer. onChange: silindikten sonra yeniden çizmek için. */
export function renderList(container, items, { t, showTool = false, onChange }) {
  container.innerHTML = '';
  const ul = document.createElement('ul');
  const fmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  for (const r of items) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = r.url;
    a.textContent = r.text;
    const small = document.createElement('small');
    small.textContent = (showTool ? r.title + ' · ' : '') + fmt.format(new Date(r.at));
    a.append(small);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'del'; del.textContent = '×';
    del.setAttribute('aria-label', t('saved.delete'));
    del.title = t('saved.delete');
    del.addEventListener('click', () => { remove(r.id); onChange?.(); });
    li.append(a, del);
    ul.append(li);
  }
  container.append(ul);
}

export function toast(text) {
  document.querySelector('.toast')?.remove();
  const d = document.createElement('div');
  d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = text;
  document.body.append(d);
  setTimeout(() => d.remove(), 2600);
}
