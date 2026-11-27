// Creates the "Typed acceptance" environment (once): warehouse connection, the checkout_completed
// metric and a running experiment on checkout_button_copy. Kept separate from sam-story's
// environments so the acceptance run never adds data to the Sam experiments.
// Writes acceptance/state.json. Requires the CLI credentials (source flagsmith/flagsmith.env).
import { writeFileSync } from 'node:fs';
import { resolveApiUrl, resolveApiKey } from '../src/api.mjs';

const API = resolveApiUrl();
const KEY = resolveApiKey(API);
const PROJECT = 1;
const ENV_NAME = 'Typed acceptance';
const FLAG = 'checkout_button_copy';

async function call(method, path, body) {
  const res = await fetch(`${API}/${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `Api-Key ${KEY}` },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}
const list = (j) => (Array.isArray(j) ? j : j.results);

const feature = list(await call('GET', `api/v1/projects/${PROJECT}/features/?search=${FLAG}`)).find((f) => f.name === FLAG);
if (!feature) throw new Error(`Flag ${FLAG} not found (it is created by sam-story's setup).`);
const option = feature.multivariate_options.find((o) => o.key === 'buy_now');

let env = list(await call('GET', `api/v1/environments/?project=${PROJECT}`)).find((e) => e.name === ENV_NAME);
env ??= await call('POST', 'api/v1/environments/', { name: ENV_NAME, project: PROJECT });
const key = env.api_key;

const conn = list(await call('GET', `api/v1/environments/${key}/warehouse-connections/`))[0] ??
  await call('POST', `api/v1/environments/${key}/warehouse-connections/`, { warehouse_type: 'postgres', config: { source: 'flagsmith_database' } });

const metric = list(await call('GET', `api/v1/environments/${key}/experiment-metrics/`)).find((m) => m.definition?.event === 'checkout_completed') ??
  await call('POST', `api/v1/environments/${key}/experiment-metrics/`, {
    name: 'Checkout completed', aggregation: 'occurrence', direction: 'up', definition: { version: 1, event: 'checkout_completed' } });

let exp = list(await call('GET', `api/v1/environments/${key}/experiments/`)).find((x) => (x.feature?.id ?? x.feature) === feature.id);
exp ??= await call('POST', `api/v1/environments/${key}/experiments/`, {
  feature: feature.id, name: 'Typed acceptance', hypothesis: 'Acceptance test for flagsmith-typed.',
  metrics: [{ metric: metric.id, expected_direction: 'increase' }],
  experiment_rollout: { enabled: true, rollout_percentage: 100, feature_state_value: { type: 'string', value: 'control' },
    multivariate_feature_state_values: [{ multivariate_feature_option: option.id, percentage_allocation: 50 }] } });
if (exp.status === 'created') exp = await call('POST', `api/v1/environments/${key}/experiments/${exp.id}/start/`);

const state = { env: ENV_NAME, envKey: key, warehouse: conn.status, metric: metric.id, experiment: exp.id, status: exp.status };
writeFileSync(new URL('./state.json', import.meta.url), JSON.stringify(state, null, 2) + '\n');
console.log(state);
