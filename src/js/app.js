// Tüm sayfalarda çalışan ortak kod: tema düğmesi ve çerez izni + Google Analytics.

function currentTheme() {
  const set = document.documentElement.dataset.theme;
  if (set) return set;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const btn = document.getElementById('theme-toggle');
if (btn) {
  btn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* gizli mod */ }
  });
}

// ---- Çerez izni: Google Analytics yalnızca ziyaretçi "Kabul et" derse yüklenir ----
const gaId = document.querySelector('meta[name="ga-id"]')?.content || '';
const I18N = JSON.parse(document.getElementById('i18n')?.textContent || '{}');
const tr = (k) => I18N[k] || k;

function getConsent() { try { return localStorage.getItem('consent'); } catch (e) { return null; } }
function setConsent(v) { try { localStorage.setItem('consent', v); } catch (e) { /* gizli mod */ } }

let gaLoaded = false;
function loadAnalytics() {
  if (gaLoaded || !gaId) return;
  gaLoaded = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', gaId);
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(gaId);
  document.head.append(s);
}

function showBanner() {
  if (document.getElementById('consent')) return;
  const box = document.createElement('div');
  box.id = 'consent';
  box.className = 'consent';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-live', 'polite');
  const p = document.createElement('p');
  p.textContent = tr('consent.text');
  const actions = document.createElement('div');
  actions.className = 'consent-actions';
  const mk = (label, cls, value) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn ' + cls; b.textContent = tr(label);
    b.addEventListener('click', () => {
      setConsent(value);
      box.remove();
      if (value === 'granted') loadAnalytics();
      else if (gaLoaded) location.reload(); // izni geri alınca analiz kodunu sayfadan kaldır
    });
    return b;
  };
  actions.append(mk('consent.reject', 'btn-ghost', 'denied'), mk('consent.accept', 'btn-accept', 'granted'));
  box.append(p, actions);
  document.body.append(box);
}

if (gaId) {
  const c = getConsent();
  if (c === 'granted') loadAnalytics();
  else if (c !== 'denied') showBanner();
  const open = document.getElementById('consent-open');
  if (open) {
    open.hidden = false;
    open.addEventListener('click', showBanner);
  }
}
