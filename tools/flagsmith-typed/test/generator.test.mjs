import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvironmentModel, mergeModels, normalize, diffEnvironments, fetchEnvironment } from '../src/model.mjs';
import { renderDts, renderJs } from '../src/render.mjs';
import { createClient } from '../src/api.mjs';
import { fixture, modelOf } from './helpers.mjs';

test('experiment flag gets literal values (control + variants); other flags are widened', () => {
  const m = normalize(modelOf('sam4'));
  assert.deepEqual(m.experimentFlags, ['checkout_button']);
  assert.deepEqual(m.flags.checkout_button, { kind: 'literal', values: ['buy_now', 'control'] });
  assert.deepEqual(m.events, ['checkout_completed']);
  // checkout_buttons exists in the project but has no experiment in this environment
  assert.deepEqual(normalize(modelOf('two-flags')).flags.checkout_buttons, { kind: 'widened', type: 'string' });
});

test('only flags with an experiment IN THIS ENVIRONMENT are experiment flags (a typo can match another real flag)', () => {
  assert.deepEqual(normalize(modelOf('development')).experimentFlags, ['checkout_button']);
  assert.deepEqual(normalize(modelOf('sam4')).experimentFlags, ['checkout_button']);
  // two flags in the project, only one with an experiment here
  assert.deepEqual(normalize(modelOf('two-flags')).experimentFlags, ['checkout_button']);
});

test('integer and boolean variants, archived flags and ended experiments', () => {
  const raw = {
    environment: { key: 'k', name: 'Test', project: 1 },
    features: [
      { id: 1, name: 'max_items', type: 'MULTIVARIATE', initial_value: 10, is_archived: false,
        multivariate_options: [{ id: 11, type: 'int', integer_value: 20, string_value: null, boolean_value: null, key: 'high' }] },
      { id: 2, name: 'new_nav', type: 'MULTIVARIATE', initial_value: false, is_archived: false,
        multivariate_options: [{ id: 21, type: 'bool', integer_value: null, string_value: null, boolean_value: true, key: 'on' }] },
      { id: 3, name: 'old_flag', type: 'STANDARD', initial_value: 'x', is_archived: true, multivariate_options: [] },
      { id: 4, name: 'finished', type: 'MULTIVARIATE', initial_value: 'a', is_archived: false,
        multivariate_options: [{ id: 41, type: 'unicode', string_value: 'b', key: 'b' }] },
    ],
    metrics: [{ id: 1, definition: { version: 1, event: 'purchase' } }, { id: 2, definition: { version: 1 } }],
    experiments: [
      { id: 1, status: 'running', feature: { id: 1 }, experiment_rollout: { feature_state_value: { type: 'int', value: 10 } } },
      { id: 2, status: 'running', feature: { id: 2 }, experiment_rollout: { feature_state_value: { type: 'bool', value: false } } },
      { id: 3, status: 'completed', feature: { id: 4 } },
    ],
  };
  const m = normalize(buildEnvironmentModel(raw));
  assert.deepEqual(m.flags.max_items, { kind: 'literal', values: [10, 20] });
  assert.deepEqual(m.flags.new_nav, { kind: 'literal', values: [false, true] });
  assert.equal(m.flags.old_flag, undefined, 'archived flags are left out');
  assert.deepEqual(m.flags.finished, { kind: 'widened', type: 'string' }, 'completed experiment is not active');
  assert.deepEqual(m.events, ['purchase'], 'metrics without an event name are ignored');
  const dts = renderDts(m);
  assert.match(dts, /"max_items": 10 \| 20;/);
  assert.match(dts, /"new_nav": false \| true;/);
  assert.match(dts, /export type ExperimentFlagName = "max_items" \| "new_nav";/);
});

test('multiple environments: names must be valid in ALL of them', () => {
  const { merged, missing } = diffEnvironments([modelOf('development'), modelOf('production')]);
  const m = normalize(merged);
  assert.deepEqual(m.experimentFlags, [], 'Production has no experiments');
  assert.deepEqual(m.events, [], 'Production has no metrics');
  assert.deepEqual(missing, [
    `event 'checkout_completed' has no metric in "Production"`,
    `experiment flag 'checkout_button' has no active experiment in "Production"`,
  ]);
  assert.match(renderDts(m), /export type ExperimentFlagName = never;/);
});

test('merging the same environment twice changes nothing', () => {
  assert.deepEqual(normalize(mergeModels([modelOf('sam4'), modelOf('sam4')])).experimentFlags, ['checkout_button']);
});

test('output is deterministic (no timestamps, sorted)', () => {
  const a = normalize(modelOf('two-flags'));
  const shuffled = fixture('two-flags');
  shuffled.features.reverse();
  const b = normalize(buildEnvironmentModel(shuffled));
  assert.equal(renderDts(a), renderDts(b));
  assert.equal(renderJs(a), renderJs(b));
});

test('generated JS is self-contained: manifest + inlined guards, no import of the tool', () => {
  const js = renderJs(normalize(modelOf('sam4')));
  assert.match(js, /export const manifest = /);
  assert.match(js, /export function withExperimentGuards/);
  assert.doesNotMatch(js, /from '\.\/suggest\.mjs'/);
  assert.equal((js.match(/^import /gm) ?? []).length, 0);
});

test('API client follows pagination', async () => {
  const pages = {
    'http://fs.test/api/v1/projects/1/features/?page_size=100': { results: [{ id: 1 }], next: 'http://fs.test/page2' },
    'http://fs.test/page2': { results: [{ id: 2 }], next: null },
  };
  const client = createClient({ apiUrl: 'http://fs.test', apiKey: 'k',
    fetchImpl: async (url) => ({ ok: true, text: async () => JSON.stringify(pages[url]) }) });
  assert.deepEqual(await client.getAll('api/v1/projects/1/features/?page_size=100'), [{ id: 1 }, { id: 2 }]);
});

test('fetchEnvironment loads experiment details for active experiments only', async () => {
  const requested = [];
  const responses = {
    'api/v1/environments/k/': { name: 'Test', project: 1 },
    'api/v1/projects/1/features/?page_size=100': [],
    'api/v1/environments/k/experiment-metrics/': [],
    'api/v1/environments/k/experiments/': [{ id: 1, status: 'running' }, { id: 2, status: 'completed' }],
    'api/v1/environments/k/experiments/1/': { id: 1, status: 'running' },
  };
  const client = {
    get: async (p) => { requested.push(p); return responses[p]; },
    getAll: async (p) => { requested.push(p); return responses[p]; },
  };
  const raw = await fetchEnvironment(client, 'k');
  assert.deepEqual(raw.experiments, [{ id: 1, status: 'running' }]);
  assert.ok(!requested.includes('api/v1/environments/k/experiments/2/'));
});
