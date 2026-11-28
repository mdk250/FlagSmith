// Records raw API responses (read-only GETs) used by the offline tests.
// Usage (from the repo root): source flagsmith/flagsmith.env && node tools/flagsmith-typed/test/record-fixtures.mjs
//
// two-flags.json is NOT recorded: it is hand-written test data with a second flag (checkout_buttons, no
// experiment) next to checkout_button, to test a typo that matches ANOTHER real flag.
import { writeFileSync } from 'node:fs';
import { createClient } from '../src/api.mjs';
import { fetchEnvironment } from '../src/model.mjs';

const ENVIRONMENTS = {
  'sam4': 'BLxTXWotDAhERK8GNmrbAf',        // "Sam 4 - correct code": experiment on checkout_button
  'development': 'jwcKPPmQVyrYyYUQcrHss5', // experiment on checkout_button
  'production': 'CnPZiSu2pma9Q7dfwrR5Vp',  // no experiments, no metrics
};
const client = createClient();
for (const [name, key] of Object.entries(ENVIRONMENTS)) {
  const raw = await fetchEnvironment(client, key);
  // Keep only the fields the model reads, so fixtures stay small and readable.
  const slim = {
    environment: raw.environment,
    features: raw.features.map(({ id, name, type, initial_value, is_archived, multivariate_options }) =>
      ({ id, name, type, initial_value, is_archived, multivariate_options: multivariate_options.map(({ id, type, string_value, integer_value, boolean_value, key }) => ({ id, type, string_value, integer_value, boolean_value, key })) })),
    metrics: raw.metrics.map(({ id, name, definition }) => ({ id, name, definition })),
    experiments: raw.experiments.map(({ id, status, feature, experiment_rollout }) => ({ id, status, feature, experiment_rollout })),
  };
  writeFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), JSON.stringify(slim, null, 2) + '\n');
  console.log(`recorded ${name}: ${slim.features.length} features, ${slim.metrics.length} metrics, ${slim.experiments.length} active experiments`);
}
