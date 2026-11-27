# Build log: flagsmith-typed

Built 2026-11-27 against a local Flagsmith 2.295.2 (Docker), `@flagsmith/flagsmith` 12.5.0, TypeScript 5.9.3,
ESLint 10.14.0 and Node 26. Each step lists what was done and how it was verified, with real output.

**Constraint:** `sam-story/` stays exactly as it was, so the original test can be reproduced.
- Before starting, the SHA-256 of all 16 files in `sam-story/` (excluding `node_modules`) was recorded. At the
  end all 16 matched (step 10).
- The acceptance test uses its own environment, so no data was added to the Sam experiments.

## The plan

The plan as agreed: 9 steps, plus 5 additions that close the gaps found when comparing the plan with the original
promise ("the editor and CI check every string against the real list").

| # | Step | Status |
|---|---|---|
| 1 | Package scaffold | ✅ |
| 2 | Generator: pagination, value types, deterministic output, per-environment rule, `--check` | ✅ |
| 3 | Typed SDK through generated `.d.ts` (no SDK fork) | ✅ |
| 4 | Runtime guards (development only) | ✅ |
| 5 | Offline tests | ✅ 32 tests |
| 6 | End-to-end acceptance test on the local instance | ✅ |
| 7 | Use it in the demo | ✅ (not clicked through in a browser) |
| 8 | Local workflow: npm scripts and pre-commit hook | ✅ |
| 9 | Documentation | ✅ `README.md` and this log |
| + | Check against several environments (`-e A -e B`) | ✅ |
| + | Fail instead of skipping when Flagsmith is unreachable (`--offline` to skip on purpose) | ✅ |
| + | `typecheck` = `flags:check && tsc` | ✅ |
| + | ESLint rule: literal names only | ✅ |
| + | GitHub CI job (`tsc`, lint, tests; no Flagsmith needed) | ✅ first GitHub run failed on Node 24 (test glob); fixed, see step 8b |

## Step 1: Scaffold

- Added a root `package.json` with dev dependencies `typescript@5.9.3`, `eslint@10.14.0` and
  `@flagsmith/flagsmith@12.5.0`. The npm package is only used for types; the browser loads the SDK from jsdelivr.
- Created `tools/flagsmith-typed/` with `src/`, `test/` and `acceptance/`.
- Added `/node_modules/` to `.gitignore`.
- ESLint 10.14.0 (2026-10-30) was chosen as the newest release at least two weeks old.

Verified:
```
added 81 packages in 7s
Version 5.9.3
v10.14.0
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
  `getExperimentFlag`. Other flags are typed by their type only, so `checkout_button` became `string` in the Sam
  4 environment. The prototype wrongly gave it literal values.

Verified against the "Sam 4" environment, in a scratch folder:
```
flagsmith-typed: wrote flagsmith.gen.d.ts, flagsmith.gen.js ... from "Sam 4 - correct code"
  experiment flags: checkout_button_copy
  events:           checkout_completed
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

- `test/record-fixtures.mjs` recorded read-only API responses for Sam 4, Development and Production into
  `test/fixtures/`.
- Tests cover:
  - the generator: value types, archived flags, completed experiments, multiple environments, determinism,
    pagination
  - the guards: every warning, warn-once, and calls passing through unchanged
  - the suggestions
  - the ESLint rule, with `RuleTester`
  - the type tests
- **Type tests use `// @ts-expect-error`** on each Sam typo, so `tsc` fails if a typo is *not* caught.
- A second type test reproduces the prototype's mistake (every flag counted as an experiment flag) and checks
  that the Sam 1 typo then gets through. That proves the per-environment rule is what catches it.

Verified:
```
✔ all three Sam typos are type errors; the correct code passes
✔ without the per-environment rule, the Sam 1 typo is NOT caught (proves the rule matters)
ℹ tests 32   ℹ pass 32   ℹ fail 0
```

## Step 6: End-to-end acceptance test

- `acceptance/setup.mjs` created the **"Typed acceptance"** environment (`gBaMiBp2SU4Q54YudRKqHm`): a
  warehouse connection, the `checkout_completed` metric (id 7), and a running experiment (id 7) on
  `checkout_button_copy`.
- Each scenario is one file (`acceptance/code/sam1-4.js`) that is **both** type-checked by `tsc` **and**
  executed with the guards on against the real SDK. Both columns of the table test the same code.

Verified (`npm run acceptance`):
```
sam1.js(5,37): error TS2345: Argument of type '"checkout_button"' is not assignable to parameter of type '"checkout_button_copy"'.
sam2.js(7,17): error TS2345: Argument of type '"checkoutCompleted"' is not assignable to parameter of type '"checkout_completed"'.
sam3.js(6,17): error TS2367: This comparison appears to be unintentional because the types '"buy_now" | "control" | undefined' and '"buy-now"' have no overlap.
sam1: [flagsmith-typed] 'checkout_button' has no active experiment in environment "Typed acceptance", so no exposure is recorded. Did you mean 'checkout_button_copy'?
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
- `demo/tsconfig.json` was added, and `npm run flags:gen` generated the types for Development.

Verified:
```
flags:check: types are up to date with "Development".   tsc -p demo: exit 0
deliberate typo trackEvent('checkoutCompleted') -> demo/app.js(48,24): error TS2345 ... tsc exit=2   (then restored)
served: app.js 200 application/javascript; flagsmith.gen.js 200 application/javascript; SDK URL 200
node import of demo/flagsmith.gen.js -> exports: flagsmith, manifest, withExperimentGuards
```

**Not verified:** clicking through the page in a real browser. No browser was available in this session. Open
http://localhost:5173 and check that the button and the "New visitor" switch still work.

## Step 8: Workflow, hook and the additions

**ESLint** (`eslint.config.js`, rule `flagsmith-typed/literal-names`):
```
eslint demo: exit 0
probe  flagsmith.getExperimentFlag(name)  ->  error ... needs a literal name ...   exit 1
```

**Several environments**, Development and Production:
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
unreachable -> "Flagsmith is not reachable at http://localhost:9 ... The check did NOT run."   exit=2
--offline   -> "check SKIPPED on purpose (--offline)."                                         exit=0
no key      -> "No API key found for http://localhost:8000. Load the CLI credentials first"    exit=2
```

**Pre-commit hook** (`.githooks/pre-commit`, enabled with `npm run hooks:install`, which sets
`core.hooksPath=.githooks`). It was run directly; no commit was made:
```
(a) clean code                     -> "pre-commit: flags, types and lint OK"   exit=0
(b) typo getExperimentFlag('checkout_buton') -> app.js(39,42): error TS2345 ... hook exit=2   (app.js restored, cmp identical)
(c) Flagsmith unreachable          -> "The check did NOT run" ... commit blocked
(d) FLAGSMITH_TYPED_OFFLINE=1      -> "check SKIPPED on purpose" ... "flags, types and lint OK"
```

## Step 8b: GitHub CI job

`.github/workflows/typecheck.yml` runs `npm ci`, `flags:check --offline`, `typecheck:tsc`, `lint` and `npm test`
on push and pull request. GitHub can't reach the local Flagsmith, so CI checks the code against the
**committed** types. The comparison with Flagsmith itself happens locally (see README, "GitHub CI job").

Verified by running the same steps locally under CI conditions: `demo/config.js` moved away, no API key,
Flagsmith URL unset.
```
npm ci: added 81 packages
flags:check --offline: check SKIPPED on purpose
typecheck:tsc (no config.js present): ok
lint: ok
test: tests 32, pass 32, fail 0
CI-sim exit=0
```
**First run on GitHub failed** (run 46066361052, commit `b3471ff`). Every step passed except the offline tests:
```
> node --test tools/flagsmith-typed/test/
Error: Cannot find module '/home/runner/work/FlagSmith/FlagSmith/tools/flagsmith-typed/test'
Node.js v24.22.3
```
- **Cause:** GitHub's Node 24 treats `node --test <folder>` as a single file to run; the local Node 26 searches
  the folder for tests. The local CI simulation ran on Node 26, so it missed this. Lesson: simulate CI on the
  same Node version CI uses.
- **Reproduced** locally with Node 24.22.3 (`npx node@24 --test tools/flagsmith-typed/test/`) and got the same
  error.
- **Fix:** the `test` script now uses a quoted pattern, `node --test "tools/flagsmith-typed/test/*.test.mjs"`,
  which Node expands itself. Verified with 32/32 passing on both Node 26 and Node 24.22.3.
- **Remaining warning** (not a failure): "Node.js 20 is deprecated" for `actions/checkout@v4` and
  `actions/setup-node@v4`. GitHub already runs them on Node 24; upgrading to v5 or later removes the warning.

## Step 9: Documentation

`README.md`: setup, usage, what each layer catches, commands, the CI split, and limits. Plus this log.

## Step 10: Final checks

```
sha256sum -c sam-story.sha256  ->  all 16 sam-story files identical
```

## Open points and known limits

- **Drift after deployment** isn't caught; that needs a server-side watcher, which is out of scope.
- Errors from multi-environment types say `type 'never'`, which is correct but not self-explanatory. The
  generator's "Not valid in every environment" report gives the reason.
- The hook loads `flagsmith/flagsmith.env`, which holds an **admin** key. Read-only keys need RBAC (Enterprise).
- **Left on the local instance:** the "Typed acceptance" environment (experiment 7, metric 7), plus a few
  identities and events from acceptance runs in that environment.
