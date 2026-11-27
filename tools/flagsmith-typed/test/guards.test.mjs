import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withExperimentGuards } from '../src/guards.mjs';
import { normalize } from '../src/model.mjs';
import { modelOf, fakeSdk } from './helpers.mjs';

const m = normalize(modelOf('sam4'));
const manifest = { environments: m.environments.map((e) => e.name), flags: m.flags, experimentFlags: m.experimentFlags, events: m.events };
const enrolled = (value) => ({ enabled: true, value, experiment: { id: 6, inExperiment: true } });

function setup(flags) {
  const warnings = [];
  const sdk = fakeSdk(flags);
  const fs = withExperimentGuards(sdk, manifest, { warn: (w) => warnings.push(w) });
  return { fs, sdk, warnings };
}

test('Sam 1: flag that exists but has no experiment here -> warning with suggestion', () => {
  const { fs, warnings } = setup({ checkout_button: { enabled: true, value: 'control' } });
  fs.getExperimentFlag('checkout_button');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /'checkout_button' has no active experiment in environment "Sam 4 - correct code"/);
  assert.match(warnings[0], /Did you mean 'checkout_button_copy'\?/);
});

test('flag that does not exist at all -> warning', () => {
  const { fs, warnings } = setup();
  fs.getExperimentFlag('checkout_buton_copy');
  assert.match(warnings[0], /'checkout_buton_copy' is not a flag in this project\. Did you mean 'checkout_button_copy'\?/);
});

test('Sam 2: unknown event -> warning with suggestion', () => {
  const { fs, warnings } = setup();
  fs.trackEvent('checkoutCompleted');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Event 'checkoutCompleted' matches no experiment metric.*Did you mean 'checkout_completed'\?/);
});

test('Sam 4: correct calls -> no warnings, and calls pass through unchanged', () => {
  const { fs, sdk, warnings } = setup({ checkout_button_copy: enrolled('buy_now') });
  const flag = fs.getExperimentFlag('checkout_button_copy');
  fs.trackEvent('checkout_completed', { value: 1 });
  fs.trackExposureEvent('checkout_button_copy');
  assert.deepEqual(warnings, []);
  assert.equal(flag.value, 'buy_now');
  assert.deepEqual(sdk.calls, [
    ['getExperimentFlag', 'checkout_button_copy'],
    ['trackEvent', 'checkout_completed', { value: 1 }],
    ['trackExposureEvent', 'checkout_button_copy', undefined],
  ]);
});

test('not enrolled -> warning', () => {
  const { fs, warnings } = setup({ checkout_button_copy: { enabled: true, value: 'control', experiment: { id: 6, inExperiment: false } } });
  fs.getExperimentFlag('checkout_button_copy');
  assert.match(warnings[0], /not enrolled in the experiment on 'checkout_button_copy'/);
});

test('null result for an experiment flag -> warning about loading', () => {
  const { fs, warnings } = setup();
  fs.getExperimentFlag('checkout_button_copy');
  assert.match(warnings[0], /returned null: flags are not loaded yet/);
});

test('value the types do not know (drift) -> warning to regenerate', () => {
  const { fs, warnings } = setup({ checkout_button_copy: enrolled('get_it_now') });
  fs.getExperimentFlag('checkout_button_copy');
  assert.match(warnings[0], /returned "get_it_now", which the generated types do not know\. Regenerate/);
});

test('each warning is shown once', () => {
  const { fs, warnings } = setup();
  for (let i = 0; i < 5; i++) fs.trackEvent('checkoutCompleted');
  assert.equal(warnings.length, 1);
});

test('other methods and properties pass through', async () => {
  const { fs, sdk } = setup();
  await fs.flushEvents();
  assert.equal(fs.identity, 'user_1');
  assert.deepEqual(sdk.calls.at(-1), ['flushEvents']);
});
