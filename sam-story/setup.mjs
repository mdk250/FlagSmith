// Creates one environment per scenario, connects it to the Flagsmith database,
// and creates Sam's metric + experiment in each. Idempotent: reuses what exists.
// The flag itself (project-level) is created beforehand with the CLI:
//   flagsmith feature create checkout_button_copy --value control --enabled
//   flagsmith feature variant add checkout_button_copy --value buy_now --key buy_now --weight 0
import { api, list, FLAG, VARIANT, EVENT, SCENARIOS, loadState, saveState } from './lib.mjs';

const PROJECT = 1;
const state = loadState();

const features = list(await api('GET', `api/v1/projects/${PROJECT}/features/?search=${FLAG}`));
const feature = features.find((f) => f.name === FLAG);
if (!feature) throw new Error(`Flag ${FLAG} not found; create it with the CLI first.`);
const option = feature.multivariate_options.find((o) => o.key === VARIANT);
if (!option) throw new Error(`Variant with key ${VARIANT} not found on ${FLAG}.`);
console.log(`flag ${FLAG} id=${feature.id}, variant ${VARIANT} id=${option.id}`);

let envs = list(await api('GET', `api/v1/environments/?project=${PROJECT}`));
for (const s of SCENARIOS) {
  let env = envs.find((e) => e.name === s.env);
  if (!env) env = await api('POST', 'api/v1/environments/', { name: s.env, project: PROJECT });
  const key = env.api_key;

  const conns = list(await api('GET', `api/v1/environments/${key}/warehouse-connections/`));
  const conn = conns[0] ?? await api('POST', `api/v1/environments/${key}/warehouse-connections/`,
    { warehouse_type: 'postgres', config: { source: 'flagsmith_database' } });

  const metrics = list(await api('GET', `api/v1/environments/${key}/experiment-metrics/`));
  const metric = metrics.find((m) => m.definition?.event === EVENT) ??
    await api('POST', `api/v1/environments/${key}/experiment-metrics/`, {
      name: 'Checkout completed', aggregation: 'occurrence', direction: 'up',
      definition: { version: 1, event: EVENT },
    });

  const exps = list(await api('GET', `api/v1/environments/${key}/experiments/`));
  let exp = exps.find((x) => (x.feature?.id ?? x.feature) === feature.id);
  if (!exp) {
    exp = await api('POST', `api/v1/environments/${key}/experiments/`, {
      feature: feature.id, name: 'Checkout button copy (Sam)',
      hypothesis: "Changing the checkout button copy to 'Buy now' increases completed checkouts.",
      metrics: [{ metric: metric.id, expected_direction: 'increase' }],
      experiment_rollout: {
        enabled: true, rollout_percentage: 100,
        feature_state_value: { type: 'string', value: 'control' },
        multivariate_feature_state_values: [{ multivariate_feature_option: option.id, percentage_allocation: 50 }],
      },
    });
  }
  if (exp.status === 'created') {
    exp = await api('POST', `api/v1/environments/${key}/experiments/${exp.id}/start/`);
  }
  state[s.id] = { env: s.env, envKey: key, experiment: exp.id, metric: metric.id, warehouse: conn.status };
  console.log(`${s.env}: env=${key} warehouse=${conn.status} metric=${metric.id} experiment=${exp.id} status=${exp.status}`);
}
saveState(state);
