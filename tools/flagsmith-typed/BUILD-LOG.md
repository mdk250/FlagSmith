# Build log: flagsmith-typed

Verified 2026-11-28 against a local Flagsmith 2.295.2 (Docker), `@flagsmith/flagsmith` 12.5.0, TypeScript 5.9.3,
ESLint 10.14.0, Node 26 locally and Node 24 in CI. Each step lists what was done and how it was verified, with real
output.

The project has one flag, `checkout_button` (default `control`, variant `buy_now`), and the metric
`checkout_completed`. The acceptance test uses its own environment, "Typed acceptance", so it never adds data to the
Sam experiments in `sam-story/`.

## The plan

The plan: 9 steps, plus 5 additions that make sure "the editor and CI check every string against the real list".

| # | Step | Status |
|---|---|---|
| 1 | Package scaffold | ✅ |
| 2 | Generator: pagination, value types, deterministic output, per-environment rule, `--check` | ✅ |
| 3 | Typed SDK through generated `.d.ts` (no SDK fork) | ✅ |
| 4 | Runtime guards (development only) | ✅ |
| 5 | Offline tests | ✅ 33 tests |
| 6 | End-to-end acceptance test on the local instance | ✅ |
| 7 | Use it in the demo | ✅ (not clicked through in a browser) |
| 8 | Local workflow: npm scripts and pre-commit hook | ✅ |
| 9 | Documentation | ✅ `README.md` and this log |
| + | Check against several environments (`-e A -e B`) | ✅ |
| + | Fail instead of skipping when Flagsmith is unreachable (`--offline` to skip on purpose) | ✅ |
| + | `typecheck` = `flags:check && tsc` | ✅ |
| + | ESLint rule: literal names only | ✅ |
| + | GitHub CI job (`tsc`, lint, tests; no Flagsmith needed) | ✅ green on GitHub |

## Step 1: Scaffold

- Added a root `package.json` with dev dependencies `typescript@5.9.3`, `eslint@10.14.0` and
  `@flagsmith/flagsmith@12.5.0`. The npm package is only used for types; the browser loads the SDK from jsdelivr.
- Created `tools/flagsmith-typed/` with `src/`, `test/` and `acceptance/`.
- Added `/node_modules/` to `.gitignore`.
- ESLint 10.14.0 (2026-10-30) was chosen as the newest release at least two weeks old.

Verified:
```
Version 5.9.3
v10.14.0
v26.11.1
```

## Step 2: Generator

- **Checked the API shapes first**: features are paginated (`count, next, previous, results`) and have
  `is_archived`, `initial_value` and `multivariate_options` (`type: unicode|int|bool`). The experiments list has
  no `experiment_rollout`, so the generator fetches details for active experiments.
- **Modules**:
  - `api.mjs`: read-only client; follows `next`; uses the CLI's host-scoped key (`FLAGSMITH_API_KEY_localhost_8000`)
  - `model.mjs`: builds the list of valid names per environment; merges several environments
  - `render.mjs`: deterministic output
  - `cli.mjs`: `generate`, `--check` and `--offline`
- **Per-environment rule**: only flags with an active experiment in the environment can be passed to
  `getExperimentFlag`. Other flags are typed by their type only.

Verified against the "Sam 4 - correct code" environment, in a scratch folder:
```
flagsmith-typed: wrote flagsmith.gen.d.ts, flagsmith.gen.js to <scratch> from "Sam 4 - correct code"
  experiment flags: checkout_button
  events:           checkout_completed
export interface FlagValues {
  "checkout_button": "buy_now" | "control";
}
export type ExperimentFlagName = "checkout_button";
export type EventName = "checkout_completed";
(second run) flagsmith.gen.d.ts: OK   flagsmith.gen.js: OK      <- identical bytes
--check: flagsmith-typed: types are up to date with "Sam 4 - correct code".   exit=0
```

## Steps 3 and 4: Typed SDK and runtime guards

- The generated `.d.ts` narrows the existing SDK types:
  `getExperimentFlag<K extends ExperimentFlagName>(name: K)` returns `{ value: FlagValues[K] }`, and
  `trackEvent(event: EventName)`. The SDK isn't forked.
- `guards.mjs` wraps the SDK in a `Proxy` and warns once per flag or event about:
  - a flag with no experiment here, or not a flag at all, with a "did you mean"
  - an identity that isn't enrolled
  - a `null` result (flags not loaded)
  - a value the types don't know (drift)
  - an event that matches no metric, with a "did you mean"
- The browser can't import from `tools/`, so the renderer **inlines** `suggest.mjs` and `guards.mjs` into
  `flagsmith.gen.js`. The generated file has no runtime dependency on the tool.

## Step 5: Offline tests

- **Fixtures:**
  - `test/record-fixtures.mjs` recorded read-only API responses for "Sam 4 - correct code", Development and
    Production into `test/fixtures/`.
  - `two-flags.json` is **hand-written**: the Sam 4 data plus a second flag, `checkout_buttons`, with no
    experiment. It's needed to test a typo that matches *another* real flag.
- **Tests cover**:
  - the generator: value types, archived flags, completed experiments, multiple environments, determinism,
    pagination
  - the guards: every warning, warn-once, and calls passing through unchanged
  - the suggestions
  - the ESLint rule, with `RuleTester`
  - the type tests
- **Type tests use `// @ts-expect-error`** on each typo, so `tsc` fails if a typo is *not* caught.
- **One test removes the per-environment rule** (every flag counted as an experiment flag) and checks that
  `getExperimentFlag('checkout_buttons')` then gets through. That proves the rule is what catches it.

Verified:
```
✔ all three Sam typos are type errors; the correct code passes
✔ a typo that matches ANOTHER real flag is caught by the per-environment rule
✔ without the per-environment rule, that typo is NOT caught (proves the rule matters)
ℹ tests 33   ℹ pass 33   ℹ fail 0
```

## Step 6: End-to-end acceptance test

- `acceptance/setup.mjs` created the **"Typed acceptance"** environment (`hxYz7cAzmmDP2ijZoybRgs`): a
  warehouse connection, the `checkout_completed` metric (id 12), and a running experiment (id 13) on
  `checkout_button`.
- Each scenario is one file (`acceptance/code/sam1-4.js`) that is **both** type-checked by `tsc` **and**
  executed with the guards on against the real SDK. Both columns of the table test the same code.

Verified (`npm run acceptance`):
```
sam1.js(5,37): error TS2345: Argument of type '"checkout-button"' is not assignable to parameter of type '"checkout_button"'.
sam2.js(7,17): error TS2345: Argument of type '"checkoutCompleted"' is not assignable to parameter of type '"checkout_completed"'.
sam3.js(6,17): error TS2367: This comparison appears to be unintentional because the types '"buy_now" | "control" | undefined' and '"buy-now"' have no overlap.
sam1: [flagsmith-typed] 'checkout-button' is not a flag in this project. Did you mean 'checkout_button'?
sam2: [flagsmith-typed] Event 'checkoutCompleted' matches no experiment metric in environment "Typed acceptance"; it is not counted by any experiment. Did you mean 'checkout_completed'?
sam3: (no warnings)
sam4: (no warnings)
| Sam 1: flag name typo      | error  OK  | warning OK  |
| Sam 2: event name typo     | error  OK  | warning OK  |
| Sam 3: variant value typo  | error  OK  | none    OK  |
| Sam 4: correct code        | passes OK  | none    OK  |
PASSED: every scenario matches the expected table.
```

## Step 7: The demo

- In `demo/index.html` the inline script was replaced by an **import map**
  (`@flagsmith/flagsmith` → jsdelivr 12.5.0 `+esm`) and `<script type="module" src="./app.js">`. The markup and
  styles are unchanged.
- `demo/app.js` is the same logic with `// @ts-check`. It imports from `./flagsmith.gen.js`, and the guards are
  on when the page runs on `localhost`.
- `demo/config.d.ts` types the git-ignored `config.js`, so `tsc` works without it, for example in CI.
- `demo/tsconfig.json` was added, and `npm run flags:gen` generated the types from Development, which runs
  experiment 8 on `checkout_button`.

Verified:
```
flags:check: types are up to date with "Development".   tsc -p demo: exit 0
deliberate typo trackEvent('checkoutCompleted') -> demo/app.js(48,24): error TS2345 ... tsc exit=2   (then restored)
served: app.js 200 application/javascript; flagsmith.gen.js 200 application/javascript; config.js 200 application/javascript
node import of demo/flagsmith.gen.js -> exports: flagsmith, manifest, withExperimentGuards | experimentFlags: ["checkout_button"]
```

**Not verified:** clicking through the page in a real browser. No browser was available in this session. Open
http://localhost:5173 and check that the button and the "New visitor" switch still work.

## Step 8: Workflow, hook and the additions

**ESLint** (`eslint.config.js`, rule `flagsmith-typed/literal-names`):
```
eslint demo: exit 0
probe  flagsmith.getExperimentFlag(name)  ->  error  getExperimentFlag() needs a literal name (e.g. getExperimentFlag('checkout_button')) ...
```

**Several environments**, Development and Production (`npm run flags:check:all-envs`):
```
Not valid in every environment (left out of the types):
  - event 'checkout_completed' has no metric in "Production"
  - experiment flag 'checkout_button' has no active experiment in "Production"
with both-environment types, tsc on the demo: app.js(39,42): error TS2345 ... parameter of type 'never'   exit=2
```
That's correct: the demo's experiment only exists in Development. After the check, the Development-only types
were restored and `typecheck` was clean.

**Unreachable, offline and no key**:
```
unreachable -> "Flagsmith is not reachable at http://localhost:9 (fetch failed). The check did NOT run."   exit=2
--offline   -> "check SKIPPED on purpose (--offline)."                                                    exit=0
no key      -> "No API key found for http://localhost:8000. Load the CLI credentials first"               exit=2
```

**Pre-commit hook** (`.githooks/pre-commit`, enabled with `npm run hooks:install`, which sets
`core.hooksPath=.githooks`). It was run directly:
```
(a) clean code                      -> "pre-commit: flags, types and lint OK"
(b) typo getExperimentFlag('checkout-button') -> app.js(39,42): error TS2345 ... hook exit=2   (app.js restored, cmp identical)
(c) Flagsmith unreachable           -> "pre-commit: flag check failed ..." hook exit=1, commit blocked
(d) FLAGSMITH_TYPED_OFFLINE=1       -> "check SKIPPED on purpose" ... "flags, types and lint OK"
```

## Step 8b: GitHub CI job

`.github/workflows/typecheck.yml` runs `npm ci`, `flags:check --offline`, `typecheck:tsc`, `lint` and `npm test`
on push and pull request. GitHub can't reach the local Flagsmith, so CI checks the code against the
**committed** types. The comparison with Flagsmith itself happens locally (see README, "GitHub CI job").

**The initial CI job on GitHub failed** (Actions run 46066361052) at the offline tests:
```
> node --test tools/flagsmith-typed/test/
Error: Cannot find module '/home/runner/work/FlagSmith/FlagSmith/tools/flagsmith-typed/test'
Node.js v24.22.3
```
- **Cause:** GitHub's Node 24 treats `node --test <folder>` as a single file to run; Node 26 searches the folder
  for tests.
- **Fix:** the `test` script uses a quoted pattern, `node --test "tools/flagsmith-typed/test/*.test.mjs"`, which
  Node expands itself.
- **Result:** the next run (46066690638) was green.
- **Lesson:** simulate CI on the same Node version CI uses.

Verified locally under CI conditions: `demo/config.js` moved away, no API key, Flagsmith URL unset, tests on
Node 24.22.3.
```
npm ci: added 81 packages
flags:check --offline: check SKIPPED on purpose
typecheck:tsc (no config.js present): ok
lint: ok
test on Node 24: tests 33, pass 33, fail 0
CI-sim exit=0
```
**Remaining warning** (not a failure): "Node.js 20 is deprecated" for `actions/checkout@v4` and
`actions/setup-node@v4`. GitHub already runs them on Node 24; upgrading to v5 or later removes the warning.

## Step 9: Documentation

`README.md`: setup, usage, what each layer catches, commands, the CI split, and limits. Plus this log.

## Open points and known limits

- **Drift after deployment** isn't caught; that needs a server-side watcher, which is out of scope.
- Errors from multi-environment types say `type 'never'`, which is correct but not self-explanatory. The
  generator's "Not valid in every environment" report gives the reason.
- The hook loads `flagsmith/flagsmith.env`, which holds an **admin** key. Read-only keys need RBAC (Enterprise).
- **Left on the local instance:** the "Typed acceptance" environment (experiment 13, metric 12), plus a few
  identities and events from acceptance runs in that environment.
