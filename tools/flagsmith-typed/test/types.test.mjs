// Type tests: generate types from recorded/hand-written fixtures and run tsc on code that uses them.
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
function writeTypes(target, model) {
  writeFileSync(`${target}flagsmith.gen.d.ts`, renderDts(model));
  writeFileSync(`${target}flagsmith.gen.js`, renderJs(model));
}

test('all three Sam typos are type errors; the correct code passes', () => {
  writeTypes(dir, normalize(modelOf('sam4')));
  const r = typecheck(dir);
  assert.ok(r.ok, `tsc failed:\n${r.output}`);
});

test('a typo that matches ANOTHER real flag is caught by the per-environment rule', () => {
  writeTypes(`${dir}collision/`, normalize(modelOf('two-flags')));
  const r = typecheck(`${dir}collision/`);
  assert.ok(r.ok, `tsc failed:\n${r.output}`);
});

test('without the per-environment rule, that typo is NOT caught (proves the rule matters)', () => {
  const broken = `${dir}broken/`;
  rmSync(broken, { recursive: true, force: true });
  mkdirSync(broken);
  const model = normalize(modelOf('two-flags'));
  model.experimentFlags = Object.keys(model.flags).sort(); // the mistake: every flag counts as an "experiment flag"
  for (const name of Object.keys(model.flags)) model.flags[name] = { kind: 'literal', values: ['buy_now', 'control'] };
  writeTypes(broken, model);
  copyFileSync(`${dir}collision/collision.js`, `${broken}collision.js`);
  writeFileSync(`${broken}tsconfig.json`, JSON.stringify({ extends: '../tsconfig.json', include: ['*.js', '*.d.ts'] }));
  const r = typecheck(broken);
  rmSync(broken, { recursive: true, force: true });
  assert.ok(!r.ok, 'expected tsc to fail');
  assert.match(r.output, /collision\.js\(6,1\): error TS2578: Unused '@ts-expect-error' directive/);
});
