# Sam's story: tested on a local Flagsmith

Tested 2026-11-28 against a local Flagsmith 2.295.2 (Docker), JS SDK `@flagsmith/flagsmith` 12.5.0, TypeScript 5.9.3.

**Question:** what happens to an experiment when the developer mistypes the flag name, the event name or a
variant value? And would generated types ("typed flags") have caught it?

**Answer in one line:** none of the three typos caused a single error or warning at runtime. Two lost all their
data, and one produced a confident **wrong conclusion**. Generated types flagged all three before the code ran.

## Setup

One flag, one variant and one metric:

| | Name |
|---|---|
| Flag | `checkout_button`: default `control`, variant `buy_now` (key `buy_now`) |
| Metric | `checkout_completed` (occurrence, higher is better) |
| Experiment | 100% rollout, 50% `control` / 50% `buy_now` |

Each scenario ran in **its own, freshly created environment**, each with its own warehouse connection, metric and
running experiment, so no data could mix. Each scenario ran Sam's code for **400 simulated users**: a fresh SDK
instance per user, `identify`, `getExperimentFlag`, render, then maybe `trackEvent`.

To create a real effect for the experiment to find, users converted based on **the button copy they actually saw**:
- "Buy now": 30%
- "Proceed to checkout": 20%

| Env | Scenario | Sam's code ([simulate.mjs](simulate.mjs)) |
|---|---|---|
| Sam 1 | flag name typo | `getExperimentFlag('checkout-button')` (a hyphen instead of an underscore) |
| Sam 2 | event name typo | `trackEvent('checkoutCompleted')` |
| Sam 3 | variant value typo | `flag.value === 'buy-now'` |
| Sam 4 | correct code | all names right |

## Results without typed flags

### What the simulated users experienced

Recorded by the harness, in `local-summary.json`. All 1,600 users loaded and none failed.

| Scenario | Code got a flag? | Assigned control / buy_now | Users who **saw** "Buy now" | Conversions sent |
|---|---|---|---|---|
| Sam 1: flag typo | **no (`null`) × 400** | 201 / 199 | **0** | 73 |
| Sam 2: event typo | yes | 191 / 209 | 209 | 97 |
| Sam 3: variant typo | yes | 217 / 183 | **0** | 73 |
| Sam 4: correct | yes | 210 / 190 | 190 | 93 |

### What Flagsmith stored

Counted directly in its Postgres table `experimentation_sdkexperimentationevent`:

| Scenario | Exposures (`$flag_exposure`) | Conversion events stored |
|---|---|---|
| Sam 1 | **none** | 74 × `checkout_completed` (73 users; one event stored twice, see "Other findings") |
| Sam 2 | 191 control + 209 buy_now | 97 × **`checkoutCompleted`** |
| Sam 3 | 217 control + 183 buy_now | 73 × `checkout_completed` |
| Sam 4 | 210 control + 190 buy_now | 93 × `checkout_completed` |

### What the experiment results said

From `GET .../experiments/<id>/results/`, in `results.json`:

| Scenario | Control | buy_now | Flagsmith's conclusion |
|---|---|---|---|
| Sam 1: flag typo | 0 exposures | 0 exposures | no data |
| Sam 2: event typo | 0/191 = 0.0% | 0/209 = 0.0% | no conversions at all |
| Sam 3: variant typo | 45/217 = 20.7% | 28/183 = 15.3% | **−26% lift, 5.3% chance to win: "Buy now" looks worse** ⚠️ |
| Sam 4: correct | 37/210 = 17.6% | 56/190 = 29.5% | +67% lift, 98.4% chance to win ✅ |

### What each typo did

- **Flag name typo (Sam 1): no exposures, so the whole experiment is empty.**
  - `'checkout-button'` matches no flag, so `getExperimentFlag` returned `null` for all 400 users.
  - The code fell back to "Proceed to checkout", and no exposure was sent.
  - The conversions were stored but can't be attributed to anyone.
- **Event name typo (Sam 2): exposures fine, conversions invisible.**
  - The users behaved exactly as in Sam 4: 65 of 209 converted with "Buy now" against 32 of 191 with control.
  - The events **were sent and are stored**: 97 rows of `checkoutCompleted`.
  - No metric uses that name, so the results show 0% for both groups.
- **Variant value typo (Sam 3): the most dangerous one.**
  - Exposures and conversions were all recorded "correctly", but nobody ever saw "Buy now", because the code
    compared against `'buy-now'`.
  - Both groups saw the same button, so any difference is pure chance.
  - In this run, chance made Flagsmith report that "Buy now" is **26% worse**, with only a 5.3% chance to win.
  - Chance could just as well have produced a fake *winner*. Either way the conclusion is confident and wrong,
    and the real effect (+67%, Sam 4) is never measured.
- **In none of the scenarios** did the SDK, the browser console or the server log an error or warning.

## Results with typed flags

[typed/gen-types.mjs](typed/gen-types.mjs) is a prototype of the typed-flags idea. It reads the "Sam 4"
environment through the API and writes [typed/flagsmith.gen.d.ts](typed/flagsmith.gen.d.ts):

```ts
export interface FlagValues {
  checkout_button: 'control' | 'buy_now';
}
export type ExperimentFlagName = 'checkout_button';   // flags with an experiment in THIS environment
export type EventName = 'checkout_completed';         // from this environment's metrics
```

Sam's typo code ([typed/sam-typos.js](typed/sam-typos.js), plain JS with `// @ts-check`), checked with `npx tsc -p typed`:

```
sam-typos.js(6,43):  error TS2345: Argument of type '"checkout-button"' is not assignable to parameter of type '"checkout_button"'.
sam-typos.js(10,22): error TS2345: Argument of type '"checkoutCompleted"' is not assignable to parameter of type '"checkout_completed"'.
sam-typos.js(14,16): error TS2367: This comparison appears to be unintentional because the types '"control" | "buy_now" | undefined' and '"buy-now"' have no overlap.
```

That's **3 of 3 typos caught**, with exit code 2. The correct code ([typed/sam-correct.js](typed/sam-correct.js))
passes with exit code 0. VS Code shows the same errors as red underlines while you type.

The full tool, with runtime guards, `--check`, a pre-commit hook and CI, is in
[../tools/flagsmith-typed/](../tools/flagsmith-typed/README.md).

## Other findings

- **One event was stored twice.** In Sam 1, user 1's single conversion appears twice in the database, with an
  identical timestamp. Probably the SDK delivered the same batch twice; it's the very first event of the run.
  It's harmless here: Flagsmith counts converted *identities*, not events, and Sam 1 has no exposures anyway.
- **Metrics are per environment.** Types have to be generated from the environment that holds the experiment.
- **Load:** the harness runs 5 users at a time and counts a user whose SDK doesn't load within 15 s as "failed
  to load". 0 of 1,600 users failed.

## How to reproduce

```sh
source ../flagsmith/flagsmith.env          # CLI credentials from the local setup
npm install
# one-time: the flag
flagsmith feature create checkout_button --value control --enabled
flagsmith feature variant add checkout_button --value buy_now --key buy_now --weight 0
node setup.mjs                             # environments, warehouse, metric, experiment (reuses existing)
node simulate.mjs 400                      # or: node simulate.mjs 400 sam4
# wait about a minute
node results.mjs refresh                   # refresh is allowed once every 5 minutes per experiment
node typed/gen-types.mjs <Sam 4 environment key> && npx tsc -p typed
```

New users get new identifiers on each run, so rerunning adds data to the same experiments. To start clean, delete
the four Sam environments first.

Experiments in the dashboard (project 1):
- [Sam 1](http://localhost:8000/project/1/environment/XgFetN3tDbysiczMXJfgwP/experiments/9)
- [Sam 2](http://localhost:8000/project/1/environment/R2nKPa7zerGJATgyWdDsFg/experiments/10)
- [Sam 3](http://localhost:8000/project/1/environment/3z28BTaRkpDnwzAh3Tniy2/experiments/11)
- [Sam 4](http://localhost:8000/project/1/environment/BLxTXWotDAhERK8GNmrbAf/experiments/12)

## Files

| File | Purpose |
|---|---|
| `setup.mjs`, `simulate.mjs`, `results.mjs`, `lib.mjs` | Test harness |
| `state.json` | Environment keys and experiment IDs (client-side keys, not secrets) |
| `local-summary.json` | What each simulated user was assigned, saw and did |
| `results.json` | Raw experiment results from Flagsmith |
| `typed/gen-types.mjs` | Prototype type generator |
| `typed/flagsmith.gen.d.ts`, `typed/flagsmith.gen.js` | Its output |
| `typed/sam-typos.js`, `typed/sam-correct.js` | Code under the type check |
