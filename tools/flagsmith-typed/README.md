# flagsmith-typed

Typed experiment flags for Flagsmith. This tool catches mistyped flag names, variant values and event names
**before** they silently ruin an experiment.

Flagsmith and your code each keep their own copy of names like `checkout_button`, `buy_now` and
`checkout_completed`, and nothing checks that they match. A typo produces no error. You find out when the
results come back empty, or wrong: see [../../sam-story/README.md](../../sam-story/README.md).
This tool copies the real names from Flagsmith into your code and checks every call against them.

Everything runs locally against existing Flagsmith APIs (read-only GETs). Nothing changes on the server.

## What it catches

| Layer | When | Sam 1: flag typo | Sam 2: event typo | Sam 3: variant typo |
|---|---|---|---|---|
| **Generated types** + `tsc` / VS Code | while typing, and before commit | ❌ error | ❌ error | ❌ error |
| **Runtime guards** (development only) | while the page runs | ⚠️ warning, "did you mean" | ⚠️ warning, "did you mean" | (only types catch this) |
| **ESLint `literal-names`** | before commit | makes sure names are literals, so the two rows above can check them | | |
| **`--check`** (pre-commit hook) | before commit | fails when the types are out of date with Flagsmith | | |

Proven end to end by `npm run acceptance` (see "Verify").

## Setup (three commands)

```sh
source flagsmith/flagsmith.env   # Flagsmith CLI credentials (org API key); never committed
npm install
npm run flags:gen                # writes demo/flagsmith.gen.d.ts + demo/flagsmith.gen.js
npm run hooks:install            # optional: enables the pre-commit hook in this clone
```

The environment comes from `flagsmith.json` (written by `flagsmith init`), or pass `--environment <key>`.

## Use it in code

```js
// @ts-check
import { flagsmith as sdk, manifest, withExperimentGuards } from './flagsmith.gen.js';
const flagsmith = location.hostname === 'localhost' ? withExperimentGuards(sdk, manifest) : sdk;

const flag = flagsmith.getExperimentFlag('checkout_button');      // only flags WITH an experiment here
const label = flag?.value === 'buy_now' ? 'Buy now' : 'Proceed';  // only real variant values
flagsmith.trackEvent('checkout_completed');                       // only real metric events
```

In a browser, map the SDK with an import map (see [../../demo/index.html](../../demo/index.html)).
`tsc` resolves the same name from `node_modules`.

## Commands

| Command | What it does |
|---|---|
| `npm run flags:gen` | Generate the types from Flagsmith |
| `npm run flags:check` | Fail (exit 1) if the committed types differ from Flagsmith. Exits 2 if Flagsmith is unreachable |
| `npm run flags:check -- --offline` | Skip the comparison **on purpose** (exit 0, with a clear "SKIPPED" message) |
| `npm run flags:check:all-envs` | Require names to be valid in Development **and** Production |
| `npm run typecheck` | `flags:check`, then `tsc` |
| `npm run lint` | ESLint with `flagsmith-typed/literal-names` |
| `npm test` | Offline tests: generator, guards, suggestions, ESLint rule, type tests |
| `npm run acceptance` | End-to-end test against the local Flagsmith |

CLI: `node tools/flagsmith-typed/src/cli.mjs generate [--environment <key>]... [--out <dir>] [--check] [--offline]`

## How the generator decides what's valid

- **`ExperimentFlagName`** lists only flags with a created, running or paused experiment **in the chosen
  environment**. A typo that matches *another* real flag is common (`checkout_button` next to
  `checkout_button_copy`). Without this rule it passes; `npm test` proves it.
- **`FlagValues`**: experiment flags get exactly their values (control plus the variant values). Other flags
  get only their type, because their value can be edited per environment.
- **`EventName`** lists the event names of the environment's experiment metrics.
- **Several environments** (`-e A -e B`): flags and events must exist in **all** of them. Anything missing is
  listed (for example `experiment flag 'checkout_button' has no active experiment in "Production"`), and code
  using it fails `tsc` with `... not assignable to parameter of type 'never'`.
- Output is sorted and has no timestamps, so `--check` compares files byte for byte.

## The pre-commit hook

`.githooks/pre-commit` runs `flags:check`, then `typecheck:tsc`, then `lint`.
- It loads `flagsmith/flagsmith.env` if the key isn't loaded yet.
- If Flagsmith isn't reachable, the commit is **blocked**: the check didn't run, so it doesn't pass silently.
- To skip the Flagsmith comparison on purpose: `FLAGSMITH_TYPED_OFFLINE=1 git commit ...`. The type check and
  lint still run.
- A hook can be bypassed with `git commit --no-verify`. That's why CI exists (next section).

## GitHub CI job

`.github/workflows/typecheck.yml` runs on every push and pull request. GitHub's runners **can't reach a local
Flagsmith** (`localhost:8000` is your PC), so the work is split:

| Where | Checks | Needs Flagsmith? |
|---|---|---|
| **Locally** (pre-commit hook, `npm run typecheck`) | committed types still match Flagsmith | yes |
| **GitHub CI** | the code matches the committed types; lint; offline tests | no |

The job runs, in order:
1. `npm ci`
2. `npm run flags:check -- --offline`: logs explicitly that the Flagsmith comparison is skipped
3. `npm run typecheck:tsc`: every flag, variant and event name in `demo/app.js` must match
   `demo/flagsmith.gen.d.ts`
4. `npm run lint`: names must be literals
5. `npm test`

For CI to work, these must be committed:
- `demo/flagsmith.gen.d.ts`, `demo/flagsmith.gen.js` and `demo/config.d.ts`. `config.js` itself stays
  git-ignored, and `config.d.ts` lets `tsc` check `app.js` without it.
- `package-lock.json`

**With Flagsmith Cloud** (or a self-hosted instance CI can reach), add the full comparison to the job:

```yaml
      - name: Flag check against Flagsmith
        env:
          FLAGSMITH_API_URL: https://api.flagsmith.com
          FLAGSMITH_API_KEY: ${{ secrets.FLAGSMITH_API_KEY }}   # store as a repository secret, never in the repo
        run: npm run flags:check
```

On self-hosted Flagsmith, read-only API keys need RBAC (Enterprise). Without it the server answers
`RBAC is not installed, cannot create non-admin key`, so the only option is an admin key. Keep it in CI secrets.

## Limits

- Types only help TypeScript, or JavaScript with `// @ts-check`. Other files get the runtime guards only.
- Logic bugs where every name is right (for example swapped labels) aren't caught.
- **Drift after deployment isn't caught.** If someone renames a flag in Flagsmith after the code shipped,
  nothing notices until the next `flags:check`, and the guards only run in development. Catching that would
  need a server-side watcher, which is out of scope here.
- Types are generated per environment. Generate for the environment(s) the code will run in.

## Files

| Path | Purpose |
|---|---|
| `src/cli.mjs` | `generate` / `--check` / `--offline` |
| `src/api.mjs` | Read-only Admin API client (same credentials as the Flagsmith CLI) |
| `src/model.mjs` | Builds the list of valid names per environment; merges several environments |
| `src/render.mjs` | Writes `flagsmith.gen.d.ts` and `flagsmith.gen.js` (manifest plus inlined guards) |
| `src/guards.mjs`, `src/suggest.mjs` | Runtime guards and "did you mean" |
| `src/eslint-plugin.mjs` | The `literal-names` rule |
| `test/` | Offline tests; `fixtures/` recorded with `test/record-fixtures.mjs` |
| `acceptance/` | End-to-end test in its own "Typed acceptance" environment |
| `BUILD-LOG.md` | How this was built and verified, step by step |
