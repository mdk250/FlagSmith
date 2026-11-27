// Type tests: generate types from the recorded "Sam 4" environment and run tsc on Sam's code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { normalize } from '../src/model.mjs';
import { renderDts, renderJs } from '../src/render.mjs';
import { modelOf } from './helpers.mjs';

const dir = fileURLToPath(new URL('./types/', import.meta.url));
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

function typecheck(project) {
  try {
    execFileSync(process.execPath, [tsc, '-p', project], { encoding: 'utf8' });
    return { ok: true, output: '' };
  } catch (e) {
    return { ok: false, output: `${e.stdout}${e.stderr}` };
  }
}

test('all three Sam typos are type errors; the correct code passes', () => {
  const model = normalize(modelOf('sam4'));
  writeFileSync(`${dir}flagsmith.gen.d.ts`, renderDts(model));
  writeFileSync(`${dir}flagsmith.gen.js`, renderJs(model));
  const r = typecheck(dir);
  assert.ok(r.ok, `tsc failed:\n${r.output}`);
});

test('without the per-environment rule, the Sam 1 typo is NOT caught (proves the rule matters)', () => {
  const broken = `${dir}broken/`;
  rmSync(broken, { recursive: true, force: true });
  mkdirSync(broken);
  const model = normalize(modelOf('sam4'));
  model.experimentFlags = Object.keys(model.flags).sort(); // the prototype's mistake: every flag is an "experiment flag"
  for (const name of Object.keys(model.flags)) model.flags[name] = { kind: 'literal', values: ['buy_now', 'control'] };
  writeFileSync(`${broken}flagsmith.gen.d.ts`, renderDts(model));
  writeFileSync(`${broken}flagsmith.gen.js`, renderJs(model));
  copyFileSync(`${dir}sam-typos.js`, `${broken}sam-typos.js`);
  writeFileSync(`${broken}tsconfig.json`, JSON.stringify({ extends: '../tsconfig.json', include: ['*.js', '*.d.ts'] }));
  const r = typecheck(broken);
  rmSync(broken, { recursive: true, force: true });
  assert.ok(!r.ok, 'expected tsc to fail');
  assert.match(r.output, /sam-typos\.js\(7,1\): error TS2578: Unused '@ts-expect-error' directive/);
  assert.doesNotMatch(r.output, /sam-typos\.js\((11|16),/, 'Sam 2 and Sam 3 are still caught');
});
