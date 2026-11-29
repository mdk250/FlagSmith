import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.mjs';

const model = {
  environments: [{ key: 'dev', name: 'Development' }],
  flags: {
    checkout_button: { kind: 'literal', values: ['buy_now', 'control'] },
    price_test: { kind: 'literal', values: [10, 20] },
    dark_mode: { kind: 'widened', type: 'boolean' },
  },
  experimentFlags: ['checkout_button', 'price_test'],
  events: ['checkout_completed'],
};

const run = (code, file = 'app.js', opts) => analyze(code, file, model, opts);
const codes = (code, file) => run(code, file).map((f) => f.code);
/** The source text each finding underlines. */
const underlined = (code, file) => run(code, file).map((f) => code.slice(f.start, f.end));

test('the demo app (correct names) has no findings', () => {
  const code = `
    const flag = flagsmith.getExperimentFlag('checkout_button');
    const variant = flag?.value ?? 'control';
    button.textContent = variant === 'buy_now' ? 'Buy now' : 'Proceed to checkout';
    flagsmith.trackEvent('checkout_completed');`;
  assert.deepEqual(run(code), []);
});

test('Sam 1: flag name typo is underlined, with a quick fix', () => {
  const code = `const flag = flagsmith.getExperimentFlag('checkout-button');`;
  const [f] = run(code);
  assert.equal(f.code, 'unknown-flag');
  assert.equal(code.slice(f.start, f.end), "'checkout-button'");
  assert.equal(f.replacement, "'checkout_button'");
  assert.match(f.message, /not a flag.*Did you mean 'checkout_button'\?/);
});

test('a real flag without an experiment is reported as such', () => {
  const [f] = run(`flagsmith.getExperimentFlag('dark_mode');`);
  assert.equal(f.code, 'no-experiment');
  assert.match(f.message, /no active experiment in environment "Development"/);
});

test('Sam 2: event name typo, keeping the quote style', () => {
  const [f] = run(`flagsmith.trackEvent("checkoutCompleted");`);
  assert.equal(f.code, 'unknown-event');
  assert.equal(f.replacement, '"checkout_completed"');
  assert.match(f.message, /not counted/);
});

test('Sam 3: variant typo through variables, directly, reversed and in a switch', () => {
  const code = `
    const flag = flagsmith.getExperimentFlag('checkout_button');
    const variant = flag?.value ?? 'control';
    if (flag.value === 'buy-now') {}
    if (variant !== 'buy-now') {}
    if ('buy-now' == variant) {}
    if (flagsmith.getExperimentFlag('checkout_button')?.value === 'buy-now') {}
    const { value } = flagsmith.getExperimentFlag('checkout_button');
    if (value === 'buy-now') {}
    switch (variant) { case 'buy-now': break; case 'control': break; }`;
  const found = run(code);
  assert.equal(found.length, 6);
  assert.ok(found.every((f) => f.code === 'unknown-variant' && f.replacement === "'buy_now'"));
  assert.match(found[0].message, /never true/);
  assert.match(found[1].message, /always true/);
  assert.match(found[5].message, /case never runs/);
});

test('a mistyped fallback value is reported', () => {
  assert.deepEqual(codes(`const v = flagsmith.getExperimentFlag('checkout_button')?.value ?? 'controll';`), ['unknown-variant']);
});

test('number variants are checked too', () => {
  const code = `const p = flagsmith.getExperimentFlag('price_test'); if (p.value === 30) {} if (p.value === 20) {}`;
  assert.deepEqual(underlined(code), ['30']);
});

test('the sam-story style (fs client, values in variables) is checked where names are literals', () => {
  const code = `
    const a = { flag: fs.getExperimentFlag('checkout-button'), event: 'checkout_completed', match: 'buy_now' };
    fs.trackEvent(event);`;
  assert.deepEqual(underlined(code), ["'checkout-button'"]);
});

test('getValue and hasFeature check that the flag exists', () => {
  assert.deepEqual(underlined(`flagsmith.getValue('dark_mode'); flagsmith.hasFeature('darkmode');`), ["'darkmode'"]);
});

test('no false errors: other libraries, unknown values, non-literals, shadowed names', () => {
  const code = `
    analytics.trackEvent('page_view');
    cache.getValue('anything');
    flagsmith.trackEvent(eventName);
    flagsmith.getExperimentFlag(name);
    const flag = flagsmith.getExperimentFlag('checkout_button');
    const variant = flag?.value;
    if (other === 'buy-now') {}
    if (variant === someVariable) {}
    items.map((variant) => variant === 'not-a-variant');`;
  assert.deepEqual(run(code), []);
});

test('TypeScript and TSX files are parsed', () => {
  const ts = `const f = flagsmith.getExperimentFlag('checkout-button') as Flag | null; const n: number = 1;`;
  assert.deepEqual(codes(ts, 'a.ts'), ['unknown-flag']);
  const tsx = `const f = flagsmith.getExperimentFlag('checkout_button')!; const el = <b>{f.value === 'buy-now' ? 'x' : 'y'}</b>;`;
  assert.deepEqual(codes(tsx, 'a.tsx'), ['unknown-variant']);
});

test('a custom client name pattern', () => {
  const code = `tracker.trackEvent('checkoutCompleted');`;
  assert.deepEqual(run(code), []);
  assert.equal(run(code, 'a.js', { clientPattern: '^tracker$' }).length, 1);
  assert.equal(run(code, 'a.js', { clientPattern: '([' }).length, 0); // invalid pattern falls back to the default
});

test('several environments are named in the message', () => {
  const two = { ...model, environments: [{ key: 'a', name: 'Development' }, { key: 'b', name: 'Production' }] };
  const [f] = analyze(`flagsmith.trackEvent('nope');`, 'a.js', two);
  assert.match(f.message, /environments "Development", "Production"/);
});

test('code that does not parse cleanly still gets checked', () => {
  assert.deepEqual(codes(`const flag = flagsmith.getExperimentFlag('checkout-button'); if (`), ['unknown-flag']);
});
