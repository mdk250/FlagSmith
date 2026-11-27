// Reads each scenario's experiment results from Flagsmith and saves them to results.json.
// Run `node results.mjs refresh` first to request a recompute (allowed once every 5 minutes).
import { writeFileSync } from 'node:fs';
import { api, loadState, SCENARIOS } from './lib.mjs';

const state = loadState();
const out = {};
for (const s of SCENARIOS) {
  const { envKey, experiment } = state[s.id];
  const base = `api/v1/environments/${envKey}/experiments/${experiment}`;
  if (process.argv[2] === 'refresh') await api('POST', `${base}/results/refresh/`);
  const { results } = await api('GET', `${base}/results/`);
  const m = results?.payload?.metrics?.[0];
  const v = m?.variants ?? {};
  const inf = m?.inference?.buy_now;
  const rate = (x) => (x?.n ? `${x.sum}/${x.n} = ${((100 * x.sum) / x.n).toFixed(1)}%` : '0 exposures');
  out[s.id] = { env: s.env, experiment, as_of: results?.as_of, payload: results?.payload };
  console.log(`${s.env.padEnd(28)} control ${rate(v.control).padEnd(20)} buy_now ${rate(v.buy_now).padEnd(20)}` +
    (inf ? ` lift ${(inf.lift * 100).toFixed(0)}%  chance_to_win ${(inf.chance_to_win * 100).toFixed(1)}%` : '  (no inference)'));
}
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
