// Küçük test aracı. Hem tarayıcıda hem (ileride) Node.js'te çalışır; ek kurulum gerektirmez.

export class SkipTest extends Error {}

export function createSuite() {
  const tests = [];
  return {
    test(name, fn) { tests.push({ name, fn }); },
    async run() {
      const results = [];
      for (const t of tests) {
        try {
          await t.fn();
          results.push({ name: t.name, status: 'pass' });
        } catch (e) {
          if (e instanceof SkipTest) results.push({ name: t.name, status: 'skip', message: e.message });
          else results.push({ name: t.name, status: 'fail', message: e.message });
        }
      }
      return results;
    },
  };
}

export function skip(reason) { throw new SkipTest(reason); }

export function assert(cond, msg = 'Koşul sağlanmadı') { if (!cond) throw new Error(msg); }

export function assertEqual(actual, expected, msg = '') {
  if (actual !== expected) throw new Error(`${msg} beklenen ${JSON.stringify(expected)}, gelen ${JSON.stringify(actual)}`.trim());
}

export function assertClose(actual, expected, tol = 0.005, msg = '') {
  if (typeof actual !== 'number' || Math.abs(actual - expected) > tol) {
    throw new Error(`${msg} beklenen ≈${expected}, gelen ${actual}`.trim());
  }
}

export function assertThrows(fn, ErrorClass, msg = '') {
  try { fn(); } catch (e) {
    if (ErrorClass && !(e instanceof ErrorClass)) throw new Error(`${msg} beklenmeyen hata türü: ${e.name}`.trim());
    return e;
  }
  throw new Error(`${msg} hata bekleniyordu ama oluşmadı`.trim());
}
