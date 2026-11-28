import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withExperimentGuards } from '../src/guards.mjs';
import { normalize } from '../src/model.mjs';
import { modelOf, fakeSdk } from './helpers.mjs';

// two-flags: checkout_button (experiment) and checkout_buttons (no experiment), metric checkout_completed
const m = normalize(modelOf('two-flags'));
const manifest = { environments: m.environments.map((e) => e.name), flags: m.flags, experimentFlags: m.experimentFlags, events: m.events };
const enrolled = (value) => ({ enabled: true, value, experiment: { id: 12, inExperiment: true } });

function setup(flags) {
  const warnings = [];
  const sdk = fakeSdk(flags);
  const fs = withExperimentGuards(sdk, manifest, { warn: (w) => warnings.push(w) });
  return { fs, sdk, warnings };
}

test('Sam 1: flag that does not exist -> warning with suggestion', () => {
  const { fs, warnings } = setup();
  fs.getExperimentFlag('checkout-button');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /'checkout-button' is not a flag in this project\. Did you mean 'checkout_button'\?/);
});

test('flag that exists but has no experiment here -> warning with suggestion', () => {
  const { fs, warnings } = setup({ checkout_buttons: { enabled: true, value: 'control' } });
  fs.getExperimentFlag('checkout_buttons');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /'checkout_buttons' has no active experiment in environment "Example - two flags"/);
  assert.match(warnings[0], /Did you mean 'checkout_button'\?/);
});

test('Sam 2: unknown event -> warning with suggestion', () => {
  const { fs, warnings } = setup();
  fs.trackEvent('checkoutCompleted');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Event 'checkoutCompleted' matches no experiment metric.*Did you mean 'checkout_completed'\?/);
});

test('Sam 4: correct calls -> no warnings, and calls pass through unchanged', () => {
  const { fs, sdk, warnings } = setup({ checkout_button: enrolled('buy_now') });
  const flag = fs.getExperimentFlag('checkout_button');
  fs.trackEvent('checkout_completed', { value: 1 });
  fs.trackExposureEvent('checkout_button');
  assert.deepEqual(warnings, []);
  assert.equal(flag.value, 'buy_now');
  assert.deepEqual(sdk.calls, [
    ['getExperimentFlag', 'checkout_button'],
    ['trackEvent', 'checkout_completed', { value: 1 }],
    ['trackExposureEvent', 'checkout_button', undefined],
  ]);
});

test('not enrolled -> warning', () => {
  const { fs, warnings } = setup({ checkout_button: { enabled: true, value: 'control', experiment: { id: 12, inExperiment: false } } });
  fs.getExperimentFlag('checkout_button');
  assert.match(warnings[0], /not enrolled in the experiment on 'checkout_button'/);
});

test('null result for an experiment flag -> warning about loading', () => {
  const { fs, warnings } = setup();
  fs.getExperimentFlag('checkout_button');
  assert.match(warnings[0], /returned null: flags are not loaded yet/);
});

test('value the types do not know (drift) -> warning to regenerate', () => {
  const { fs, warnings } = setup({ checkout_button: enrolled('get_it_now') });
  fs.getExperimentFlag('checkout_button');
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
