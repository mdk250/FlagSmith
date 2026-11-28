// End-to-end acceptance test against the local Flagsmith ("Typed acceptance" environment).
//   1. generates the types from Flagsmith            (the real generator CLI)
//   2. type-checks Sam's four code versions           (tsc)
//   3. runs the same four code versions with the guards on, using the real SDK
//   4. compares every cell with the expected table; exit 0 only if all match
// Usage (repo root): source flagsmith/flagsmith.env && npm run acceptance
// Run acceptance/setup.mjs once first.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createFlagsmithInstance } from '@flagsmith/flagsmith/isomorphic';
import { withExperimentGuards } from '../src/guards.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { envKey, env } = JSON.parse(readFileSync(here('./state.json'), 'utf8'));
const API = process.env.FLAGSMITH_API_URL ?? 'http://localhost:8000';

const EXPECTED = {
  sam1: { title: 'Sam 1: flag name typo', tsc: 'error', guard: /'checkout-button' is not a flag in this project\. Did you mean 'checkout_button'\?/ },
  sam2: { title: 'Sam 2: event name typo', tsc: 'error', guard: /Event 'checkoutCompleted' matches no experiment metric.*Did you mean 'checkout_completed'\?/ },
  sam3: { title: 'Sam 3: variant value typo', tsc: 'error', guard: null },
  sam4: { title: 'Sam 4: correct code', tsc: 'ok', guard: null },
};

// 1. Generate
console.log(`1. Generating types from "${env}" (${envKey})`);
const cli = here('../src/cli.mjs');
console.log(execFileSync(process.execPath, [cli, 'generate', '-e', envKey, '--out', here('./code')], { encoding: 'utf8' }).trim());

// 2. Type-check
console.log('\n2. Type-checking Sam\'s code (tsc)');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
let tscOut = '';
try { execFileSync(process.execPath, [tsc, '-p', here('./code')], { encoding: 'utf8' }); } catch (e) { tscOut = `${e.stdout}${e.stderr}`; }
const tscErrors = {};
for (const line of tscOut.split('\n')) {
  const m = line.match(/(sam\d)\.js\(\d+,\d+\): (error TS\d+: .*)/);
  if (m) (tscErrors[m[1]] ??= []).push(m[2]);
}
console.log(tscOut.trim() || '(no errors)');

// 3. Run with guards, real SDK
console.log('\n3. Running Sam\'s code with the guards on (real SDK, 3 users per scenario)');
const { manifest } = await import(`${new URL('./code/flagsmith.gen.js', import.meta.url)}`).catch(async () => {
  // The generated file re-exports the browser SDK; if that cannot load in Node, read the manifest literal instead.
  const src = readFileSync(here('./code/flagsmith.gen.js'), 'utf8');
  return { manifest: JSON.parse(src.match(/export const manifest = (\{[\s\S]*?\n\});/)[1]) };
});
const timeout = (p, ms, what) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error(`${what} timed out`)), ms))]);
const guardWarnings = {};
for (const id of Object.keys(EXPECTED)) {
  const { samCode } = await import(`./code/${id}.js`);
  const warnings = new Set();
  for (let i = 0; i < 3; i++) {
    const sdk = createFlagsmithInstance();
    await timeout(sdk.init({ environmentID: envKey, api: `${API}/api/v1/`, enableEvents: true,
      eventProcessorConfig: { eventsApiUrl: `${API}/api/` } }), 15000, 'init');
    await timeout(sdk.identify(`acceptance-${id}-${Date.now()}-${i}`), 15000, 'identify');
    samCode(withExperimentGuards(sdk, manifest, { warn: (w) => warnings.add(w) }));
    await sdk.flushEvents();
    await sdk.close?.();
  }
  guardWarnings[id] = [...warnings];
  console.log(`${id}: ${guardWarnings[id].length ? guardWarnings[id].join('\n      ') : '(no warnings)'}`);
}

// 4. Compare
console.log('\n4. Result');
let failures = 0;
const rows = [];
for (const [id, exp] of Object.entries(EXPECTED)) {
  const tscActual = tscErrors[id] ? 'error' : 'ok';
  const tscPass = tscActual === exp.tsc;
  const w = guardWarnings[id];
  const guardPass = exp.guard ? w.length === 1 && exp.guard.test(w[0]) : w.length === 0;
  const notEnrolled = w.some((x) => /not enrolled/.test(x));
  if (!tscPass || !guardPass) failures++;
  rows.push(`| ${exp.title.padEnd(26)} | ${(tscActual === 'error' ? 'error' : 'passes').padEnd(6)} ${tscPass ? 'OK ' : 'BAD'} | ${(w.length ? 'warning' : 'none').padEnd(7)} ${guardPass ? 'OK ' : 'BAD'}${notEnrolled ? ' (not enrolled!)' : ''} |`);
}
console.log('| Scenario                   | tsc           | runtime guard |');
console.log('|----------------------------|---------------|---------------|');
console.log(rows.join('\n'));
console.log(failures ? `\nFAILED: ${failures} scenario(s) did not match the expected table.` : '\nPASSED: every scenario matches the expected table.');
process.exit(failures ? 1 : 0);
