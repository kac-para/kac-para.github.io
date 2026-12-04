// Hesaplama testlerini tarayıcı olmadan çalıştırır (GitHub'da kullanılır).
// Çalıştırma: node tests/run-node.mjs   (Node.js gerekir)
import { readFile } from 'node:fs/promises';
import { createSuite } from './harness.js';
import registerSalary from './salary.test.js';
import registerTools from './tools.test.js';

const read = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf-8'));
const fixture = await read('./fixtures/params-test.json');
const realData = await read('../data/parameters.json');

const suite = createSuite();
registerSalary(suite.test, { fixture, realData });
registerTools(suite.test, { realData, inflation: await read('../data/inflation.json') });
const results = await suite.run();

const icon = { pass: '✔', fail: '✘', skip: '–' };
for (const r of results) console.log(`${icon[r.status]} ${r.name}${r.message ? '\n    ' + r.message : ''}`);
const n = (s) => results.filter((r) => r.status === s).length;
console.log(`\n${n('pass')} geçti, ${n('fail')} başarısız, ${n('skip')} atlandı`);
process.exit(n('fail') ? 1 : 0);
