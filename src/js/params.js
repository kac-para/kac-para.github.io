// parameters.json dosyasını okuyan ve kontrol eden yardımcılar.

// verified = resmî kaynakla doğrulandı; announced = birden fazla haber aynı rakamı verdi, resmî yayın bekleniyor
export const STATUSES = ['verified', 'announced', 'needs_verification'];
export const USABLE = ['verified', 'announced'];
const FIELDS = ['value', 'source_url', 'effective_date', 'last_checked', 'status'];

/** Dosyanın yapısını kontrol eder; hata listesi döner (boş liste = sorun yok). */
export function validateParameterFile(data) {
  const errors = [];
  if (!data || typeof data.years !== 'object') return ['"years" bölümü yok.'];
  for (const [year, sections] of Object.entries(data.years)) {
    for (const [section, params] of Object.entries(sections)) {
      for (const [key, entry] of Object.entries(params)) {
        const where = `${year}.${section}.${key}`;
        for (const f of FIELDS) if (!(f in entry)) errors.push(`${where}: "${f}" alanı yok.`);
        if (!STATUSES.includes(entry.status)) errors.push(`${where}: status geçersiz (${entry.status}).`);
        if (USABLE.includes(entry.status) && !entry.source_url) errors.push(`${where}: ${entry.status} ama source_url boş.`);
        if (USABLE.includes(entry.status) && !entry.last_checked) errors.push(`${where}: ${entry.status} ama last_checked boş.`);
      }
    }
  }
  return errors;
}

/** Bir yılın bir bölümünü (ör. 2026 / salary) hesaplamaya hazır düz nesneye çevirir. */
export function getSection(data, year, section) {
  const entries = data?.years?.[year]?.[section];
  if (!entries) throw new Error(`${year} yılı için "${section}" parametreleri yok.`);
  const values = {};
  const unverified = [];   // resmî olarak doğrulanmamış (announced dahil)
  const announced = [];    // haberlerle açıklanmış, resmî yayın bekleyen
  let lastChecked = null;
  for (const [key, entry] of Object.entries(entries)) {
    values[key] = entry.value;
    if (entry.status !== 'verified') unverified.push(key);
    if (entry.status === 'announced') announced.push(key);
    if (entry.last_checked && (!lastChecked || entry.last_checked > lastChecked)) lastChecked = entry.last_checked;
  }
  return { values, entries, unverified, announced, lastChecked };
}

/** Tarayıcıda parameters.json'ı yükler. */
export function basePath() {
  return document.querySelector('meta[name="base-path"]')?.content || '';
}

export async function loadParameters(url = basePath() + '/data/parameters.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Parametre dosyası yüklenemedi: ' + res.status);
  return res.json();
}
