// Simulates N users per scenario. Each user gets a fresh SDK instance (like a browser tab),
// runs Sam's code for that scenario, and converts based on the button copy they actually SAW:
// "Buy now" 30%, "Proceed to checkout" 20%.
// Usage: node simulate.mjs [usersPerScenario] [scenarioId ...]   e.g. node simulate.mjs 400 sam4
import { createFlagsmithInstance } from '@flagsmith/flagsmith/isomorphic';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { loadState, SCENARIOS } from './lib.mjs';

const N = Number(process.argv[2] ?? 400);
const ONLY = process.argv.slice(3);
const BATCH = 5;            // concurrent users; 20 stalled the local server on a cold burst
const STEP_TIMEOUT = 15000; // a user whose init/identify takes longer is counted as "failed to load"

function withTimeout(name, p) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} timed out`)), STEP_TIMEOUT))]);
}
const CONVERSION = { 'Buy now': 0.30, 'Proceed to checkout': 0.20 };
const RUN = Date.now().toString(36);
const state = loadState();

// Deterministic RNG so every scenario gets the same sequence of random draws.
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

// Sam's code, one version per scenario. This is the "app code" under test.
const SAM_CODE = {
  // Typo 1: flag name is missing "_copy" (checkout_button exists, but is not in this env's experiment)
  sam1: (fs) => ({ flag: fs.getExperimentFlag('checkout_button'), event: 'checkout_completed', match: 'buy_now' }),
  // Typo 2: event name camelCase instead of snake_case
  sam2: (fs) => ({ flag: fs.getExperimentFlag('checkout_button_copy'), event: 'checkoutCompleted', match: 'buy_now' }),
  // Typo 3: variant value with a hyphen instead of an underscore
  sam3: (fs) => ({ flag: fs.getExperimentFlag('checkout_button_copy'), event: 'checkout_completed', match: 'buy-now' }),
  // Correct code (what typed flags force you to write)
  sam4: (fs) => ({ flag: fs.getExperimentFlag('checkout_button_copy'), event: 'checkout_completed', match: 'buy_now' }),
};

async function runUser(s, envKey, i, rand) {
  const fs = createFlagsmithInstance();
  const identifier = `${s.id}-${RUN}-user-${i}`;
  try {
    await withTimeout('init', fs.init({
      environmentID: envKey,
      api: 'http://localhost:8000/api/v1/',
      enableEvents: true,
      eventProcessorConfig: { eventsApiUrl: 'http://localhost:8000/api/' },
    }));
    await withTimeout('identify', fs.identify(identifier));
  } catch (e) {
    return { failed: e.message };
  }

  // Harness only: the variant Flagsmith really assigned (getAllFlags records no exposure).
  const assigned = fs.getAllFlags().checkout_button_copy?.value ?? '(none)';

  const { flag, event, match } = SAM_CODE[s.id](fs);
  const shown = flag?.value === match ? 'Buy now' : 'Proceed to checkout';
  const converted = rand() < CONVERSION[shown];
  if (converted) fs.trackEvent(event);
  await fs.flushEvents();
  await fs.close?.();
  return { assigned, shown, converted, flagFound: flag != null };
}

const SUMMARY = new URL('./local-summary.json', import.meta.url);
const summary = existsSync(SUMMARY) ? JSON.parse(readFileSync(SUMMARY, 'utf8')) : { scenarios: {} };
for (const s of SCENARIOS.filter((x) => !ONLY.length || ONLY.includes(x.id))) {
  const { envKey } = state[s.id];
  const rand = rng(42);
  const all = [];
  for (let i = 0; i < N; i += BATCH) {
    const draws = Array.from({ length: Math.min(BATCH, N - i) }, () => rand());
    all.push(...await Promise.all(draws.map((d, j) => runUser(s, envKey, i + j, () => d))));
  }
  const rows = all.filter((r) => !r.failed);
  const failed = all.filter((r) => r.failed).reduce((m, r) => ((m[r.failed] = (m[r.failed] ?? 0) + 1), m), {});
  const by = (k) => rows.reduce((m, r) => ((m[r[k]] = (m[r[k]] ?? 0) + 1), m), {});
  const conv = {};
  for (const r of rows) {
    conv[r.assigned] ??= { users: 0, converted: 0, sawBuyNow: 0 };
    conv[r.assigned].users++;
    conv[r.assigned].converted += r.converted ? 1 : 0;
    conv[r.assigned].sawBuyNow += r.shown === 'Buy now' ? 1 : 0;
  }
  summary.scenarios[s.id] = {
    env: s.env, envKey, run: RUN, at: new Date().toISOString(), usersAttempted: N, failedToLoad: failed,
    flagFoundByCode: by('flagFound'), assigned: by('assigned'), shown: by('shown'),
    conversionsSent: rows.filter((r) => r.converted).length, byAssignedVariant: conv,
  };
  console.log(`${s.env}:`, JSON.stringify(summary.scenarios[s.id]));
}
writeFileSync(SUMMARY, JSON.stringify(summary, null, 2) + '\n');
console.log('done; events flushed. Wait ~1 minute, then run results.mjs');
