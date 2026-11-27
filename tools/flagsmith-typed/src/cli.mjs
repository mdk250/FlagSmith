#!/usr/bin/env node
// flagsmith-typed generate [--environment <key>]... [--out <dir>] [--check] [--offline]
//
//   --environment  Environment key(s). Repeat to require names valid in ALL of them.
//                  Default: "environment" from flagsmith.json.
//   --out          Output directory (default: current directory). Writes flagsmith.gen.d.ts + flagsmith.gen.js.
//   --check        Do not write; exit 1 if the files on disk differ from what would be generated.
//   --offline      With --check: skip on purpose (exit 0) instead of failing when Flagsmith is unreachable.
//
// Exit codes: 0 ok, 1 out of date, 2 error (including Flagsmith unreachable).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { createClient, readProjectConfig, UnreachableError } from './api.mjs';
import { fetchEnvironment, buildEnvironmentModel, diffEnvironments, normalize } from './model.mjs';
import { renderDts, renderJs } from './render.mjs';

function parseArgs(argv) {
  const args = { environments: [], out: '.', check: false, offline: false, command: argv[0] };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--environment' || a === '-e') args.environments.push(argv[++i]);
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--check') args.check = true;
    else if (a === '--offline') args.offline = true;
    else throw new Error(`Unknown option: ${a}`);
  }
  return args;
}

function firstDifference(a, b) {
  const al = a.split('\n'); const bl = b.split('\n');
  for (let i = 0; i < Math.max(al.length, bl.length); i++) {
    if (al[i] !== bl[i]) return `line ${i + 1}:\n    on disk:   ${al[i] ?? '(missing)'}\n    generated: ${bl[i] ?? '(missing)'}`;
  }
  return '';
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command !== 'generate') {
    console.error('Usage: flagsmith-typed generate [--environment <key>]... [--out <dir>] [--check] [--offline]');
    return 2;
  }
  if (args.offline) {
    if (!args.check) { console.error('--offline only makes sense with --check (generating needs Flagsmith).'); return 2; }
    console.warn('flagsmith-typed: check SKIPPED on purpose (--offline). Generated types were not compared with Flagsmith.');
    return 0;
  }
  const config = readProjectConfig();
  const envKeys = args.environments.length ? args.environments : [config.environment].filter(Boolean);
  if (!envKeys.length) { console.error('No environment: pass --environment <key> or run `flagsmith init`.'); return 2; }

  const client = createClient();
  const models = [];
  for (const key of envKeys) models.push(buildEnvironmentModel(await fetchEnvironment(client, key)));
  const { merged, missing } = diffEnvironments(models);
  const model = normalize(merged);

  const outDir = resolve(args.out);
  const files = { 'flagsmith.gen.d.ts': renderDts(model), 'flagsmith.gen.js': renderJs(model) };
  const envNames = model.environments.map((e) => `"${e.name}"`).join(', ');

  if (missing.length) {
    console.log(`Not valid in every environment (left out of the types):\n${missing.map((m) => `  - ${m}`).join('\n')}`);
  }

  if (args.check) {
    const stale = [];
    for (const [name, content] of Object.entries(files)) {
      const p = resolve(outDir, name);
      const onDisk = existsSync(p) ? readFileSync(p, 'utf8') : null;
      if (onDisk !== content) stale.push(`  ${relative(process.cwd(), p)}: ${onDisk === null ? 'missing' : firstDifference(onDisk, content)}`);
    }
    if (stale.length) {
      console.error(`flagsmith-typed: generated types are OUT OF DATE with ${envNames}:\n${stale.join('\n')}\nRun: npm run flags:gen`);
      return 1;
    }
    console.log(`flagsmith-typed: types are up to date with ${envNames}.`);
    return 0;
  }

  mkdirSync(outDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(resolve(outDir, name), content);
  console.log(`flagsmith-typed: wrote ${Object.keys(files).join(', ')} to ${relative(process.cwd(), outDir) || '.'} from ${envNames}`);
  console.log(`  experiment flags: ${model.experimentFlags.join(', ') || '(none)'}`);
  console.log(`  events:           ${model.events.join(', ') || '(none)'}`);
  return 0;
}

main().then((code) => process.exit(code), (e) => {
  if (e instanceof UnreachableError) {
    console.error(`flagsmith-typed: ${e.message}\nThe check did NOT run. Start Flagsmith, or pass --offline to skip on purpose.`);
  } else {
    console.error(`flagsmith-typed: ${e.message}`);
  }
  process.exit(2);
});
