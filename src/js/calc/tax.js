// Genel vergi yardımcıları. Tarayıcıda ve testlerde aynı kod çalışır.

/** Kuruş hassasiyetine yuvarlar (2 ondalık). */
export function round2(x) {
  return Math.round((x + Math.sign(x) * Number.EPSILON) * 100) / 100;
}

/**
 * Dilimlerin doğru biçimde olup olmadığını kontrol eder.
 * Biçim: [{ up_to: 100, rate: 0.1 }, ..., { up_to: null, rate: 0.3 }]
 */
export function validateBrackets(brackets) {
  if (!Array.isArray(brackets) || brackets.length === 0) return 'Dilim listesi boş.';
  let prev = 0;
  for (let i = 0; i < brackets.length; i++) {
    const b = brackets[i];
    const last = i === brackets.length - 1;
    if (typeof b.rate !== 'number' || b.rate < 0 || b.rate >= 1) return `Dilim ${i + 1}: oran 0 ile 1 arasında olmalı.`;
    if (last) {
      if (b.up_to !== null) return 'Son dilimin up_to değeri null olmalı.';
    } else {
      if (typeof b.up_to !== 'number' || b.up_to <= prev) return `Dilim ${i + 1}: up_to artan bir sayı olmalı.`;
      prev = b.up_to;
    }
  }
  return null;
}

/** Yıl başından bu yana biriken matrah için toplam (kümülatif) vergi. */
export function cumulativeTax(income, brackets) {
  let tax = 0;
  let lower = 0;
  for (const b of brackets) {
    const upper = b.up_to === null ? Infinity : b.up_to;
    if (income <= lower) break;
    tax += (Math.min(income, upper) - lower) * b.rate;
    lower = upper;
  }
  return tax;
}

/** Kümülatif matrahın girdiği dilimin sırası (0'dan başlar). */
export function bracketIndexFor(income, brackets) {
  for (let i = 0; i < brackets.length; i++) {
    const b = brackets[i];
    if (b.up_to === null || income <= b.up_to) return i;
  }
  return brackets.length - 1;
}
