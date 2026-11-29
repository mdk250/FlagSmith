// Resets the demo's experiment in the local Flagsmith: `npm run demo:reset`.
//
//   1. Pauses and deletes the live experiment on the demo flag (Flagsmith has no "reset" action).
//   2. Creates it again with the same name, hypothesis, metrics and rollout, and starts it.
//   3. Deletes the environment's stored SDK events from before the new start (no API for this,
//      so it runs SQL in the local Postgres container).
//   4. Checks that the flag is now served through the new experiment, and updates the dashboard
//      link in demo/README.md.
//
// The demo itself needs no change: it finds the experiment by environment key and flag name.
// Settings come from flagsmith.json; the API key from FLAGSMITH_API_KEY_<host> or flagsmith/flagsmith.env.
// Options: --flag <name> (default checkout_button). Env: FLAGSMITH_DB_CONTAINER (default flagsmith_postgres).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const root = new URL('../', import.meta.url);
const config = JSON.parse(readFileSync(new URL('flagsmith.json', root), 'utf8'));
const API = config.apiUrl.replace(/\/+$/, '');
const ENV_KEY = config.environment;
const PROJECT = config.project;
const flagArg = process.argv.indexOf('--flag');
const FLAG = flagArg > -1 ? process.argv[flagArg + 1] : 'checkout_button';
const DB_CONTAINER = process.env.FLAGSMITH_DB_CONTAINER ?? 'flagsmith_postgres';
const README = new URL('demo/README.md', root);

// Defaults, used only when the flag has no experiment to copy settings from.
const DEFAULTS = {
  name: 'Checkout button copy',
  hypothesis: "Changing the checkout button copy to 'Buy now' increases completed checkouts.",
  event: 'checkout_completed',
  control: 'control',
};

if (!/^[A-Za-z0-9]+$/.test(ENV_KEY)) fail(`Unexpected environment key in flagsmith.json: ${ENV_KEY}`);

const KEY_VAR = `FLAGSMITH_API_KEY_${new URL(API).host.replace(/[^A-Za-z0-9]/g, '_')}`;
const KEY = process.env[KEY_VAR] ?? readEnvFile(new URL('flagsmith/flagsmith.env', root))[KEY_VAR];
if (!KEY) fail(`${KEY_VAR} is not set and not found in flagsmith/flagsmith.env.`);

const base = `api/v1/environments/${ENV_KEY}/experiments`;
const env = await api('GET', `api/v1/environments/${ENV_KEY}/`);
console.log(`Environment: ${env.name} (${ENV_KEY})`);

// 1. Find the live experiment and copy its settings.
const live = list(await api('GET', `${base}/`)).filter((x) => x.feature?.name === FLAG && x.status !== 'completed');
if (live.length > 1) fail(`More than one live experiment on '${FLAG}': ${live.map((x) => x.id).join(', ')}. Resolve this in the dashboard.`);
let spec;
if (live.length === 1) {
  const old = await api('GET', `${base}/${live[0].id}/`);
  const r = old.experiment_rollout;
  spec = {
    feature: old.feature.id, name: old.name, hypothesis: old.hypothesis,
    metrics: old.metrics.map((m) => ({ metric: m.metric, expected_direction: m.expected_direction })),
    experiment_rollout: {
      enabled: r.enabled, rollout_percentage: r.rollout_percentage,
      feature_state_value: r.feature_state_value,
      multivariate_feature_state_values: r.multivariate_feature_state_values,
    },
  };
  if (old.status === 'running') {
    await api('POST', `${base}/${old.id}/pause/`);
    console.log(`Paused experiment ${old.id}`);
  }
  await api('DELETE', `${base}/${old.id}/`);
  console.log(`Deleted experiment ${old.id} ("${old.name}")`);
} else {
  console.log(`No live experiment on '${FLAG}'; creating one from the defaults.`);
  spec = await defaultSpec();
}

// 2. Create and start the new one.
let exp = await api('POST', `${base}/`, spec);
exp = await api('POST', `${base}/${exp.id}/start/`);
console.log(`Created and started experiment ${exp.id} at ${exp.started_at}`);

// 3. Clear the stored events from before the new start. Results only count events after the start
//    anyway; this makes the environment's event store empty too.
const sql = `delete from experimentation_sdkexperimentationevent where environment_key = '${ENV_KEY}' and timestamp < '${new Date(exp.started_at).toISOString()}'`;
try {
  const out = execFileSync('docker', ['exec', DB_CONTAINER, 'sh', '-c',
    'psql -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-flagsmith}" -tAc "$0"', sql], { encoding: 'utf8' });
  console.log(`Deleted ${out.trim().replace(/^DELETE\s+/, '')} stored events`);
} catch (err) {
  console.warn(`Could not clear stored events via docker (${err.message.split('\n')[0]}).`);
  console.warn('The new experiment still starts empty: results only count events after its start.');
}

// 4. Check the demo flag is served through the new experiment (fetching flags sends no events).
const res = await fetch(`${API}/api/v1/identities/?identifier=reset-check-${randomUUID()}`, {
  headers: { 'X-Environment-Key': ENV_KEY },
});
const flag = (await res.json()).flags?.find((f) => f.feature.name === FLAG);
const served = flag?.metadata?.experiment;
if (served?.id !== exp.id) fail(`'${FLAG}' is not served through experiment ${exp.id} (got ${JSON.stringify(served)}).`);
console.log(`Verified: '${FLAG}' is served through experiment ${exp.id}`);

if (existsSync(README)) {
  const text = readFileSync(README, 'utf8');
  const next = text
    .replace(/(environment\/[A-Za-z0-9]+\/experiments\/)\d+/g, `$1${exp.id}`)
    .replace(/(last reset on )\d{4}-\d{2}-\d{2}( and is now experiment )\d+/, `$1${exp.started_at.slice(0, 10)}$2${exp.id}`);
  if (next !== text) { writeFileSync(README, next); console.log('Updated demo/README.md'); }
}
console.log(`\nDashboard: ${API}/project/${PROJECT}/environment/${ENV_KEY}/experiments/${exp.id}`);
console.log('In the demo, click "New visitor" for a fresh user.');

// ---- helpers ----

async function defaultSpec() {
  const features = list(await api('GET', `api/v1/projects/${PROJECT}/features/?search=${encodeURIComponent(FLAG)}`));
  const feature = features.find((f) => f.name === FLAG) ?? fail(`Flag '${FLAG}' not found in project ${PROJECT}.`);
  const options = feature.multivariate_options ?? [];
  if (!options.length) fail(`Flag '${FLAG}' has no variants to test.`);
  const metrics = list(await api('GET', `api/v1/environments/${ENV_KEY}/experiment-metrics/`));
  const metric = metrics.find((m) => m.definition?.event === DEFAULTS.event)
    ?? fail(`No metric for event '${DEFAULTS.event}' in this environment.`);
  const share = Math.floor(100 / (options.length + 1));
  return {
    feature: feature.id, name: DEFAULTS.name, hypothesis: DEFAULTS.hypothesis,
    metrics: [{ metric: metric.id, expected_direction: 'increase' }],
    experiment_rollout: {
      enabled: true, rollout_percentage: 100,
      feature_state_value: { type: 'string', value: DEFAULTS.control },
      multivariate_feature_state_values: options.map((o) => ({ multivariate_feature_option: o.id, percentage_allocation: share })),
    },
  };
}

async function api(method, path, body) {
  const res = await fetch(`${API}/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Api-Key ${KEY}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) fail(`${method} ${path} -> HTTP ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

function list(json) { return Array.isArray(json) ? json : json.results; }

/** Reads `export NAME=value` lines from a shell env file. */
function readEnvFile(url) {
  if (!existsSync(url)) return {};
  const vars = {};
  for (const line of readFileSync(url, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) vars[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return vars;
}

function fail(message) {
  console.error(`demo:reset: ${message}`);
  process.exit(1);
}
