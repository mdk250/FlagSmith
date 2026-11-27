# Sam's story: tested on a local Flagsmith

Tested 2026-11-27 against a local Flagsmith 2.295.2 (Docker), JS SDK `@flagsmith/flagsmith` 12.5.0, TypeScript 5.9.3.

**Question:** what happens to an experiment when the developer mistypes the flag name, the event name or a
variant value? And would generated types ("typed flags") have caught it?

**Answer in one line:** none of the three typos caused a single error or warning at runtime. Two lost all
their data, and one produced a confident **wrong winner**. Generated types flagged all three before the code ran.

## Setup

One flag, one variant and one metric, using the exact names from the story:

| | Name |
|---|---|
| Flag (project-level) | `checkout_button_copy`: default `control`, variant `buy_now` (key `buy_now`) |
| Metric | `checkout_completed` (occurrence, higher is better) |
| Experiment | 100% rollout, 50% `control` / 50% `buy_now` |

Each scenario ran in **its own environment**, each with its own warehouse connection, metric and running
experiment, so no data could mix. Each scenario ran Sam's code for **400 simulated users**: a fresh SDK
instance per user, `identify`, `getExperimentFlag`, render, then maybe `trackEvent`.

To create a real effect for the experiment to find, users converted based on **the button copy they actually saw**:
- "Buy now": 30%
- "Proceed to checkout": 20%

| Env | Scenario | Sam's code |
|---|---|---|
| Sam 1 | flag name typo | `getExperimentFlag('checkout_button')` |
| Sam 2 | event name typo | `trackEvent('checkoutCompleted')` |
| Sam 3 | variant value typo | `flag.value === 'buy-now'` |
| Sam 4 | correct code | all names right |

## Results without typed flags

### What the simulated users experienced

Recorded by the harness, in `local-summary.json`:

| Scenario | Assigned control / buy_now | Users who **saw** "Buy now" | Conversions sent |
|---|---|---|---|
| Sam 1: flag typo | 188 / 212 | **0** | 73 |
| Sam 2: event typo | 205 / 195 | 195 | 95 |
| Sam 3: variant typo | 209 / 191 | **0** | 73 |
| Sam 4: correct | 199 / 201 | 201 | 99 |

### What Flagsmith stored

Counted directly in its Postgres table `experimentation_sdkexperimentationevent`:

| Scenario | Exposures (`$flag_exposure`) | Conversion events stored |
|---|---|---|
| Sam 1 | **none** | 73 × `checkout_completed` |
| Sam 2 | 205 control + 195 buy_now | 95 × **`checkoutCompleted`** |
| Sam 3 | 209 control + 191 buy_now | 73 × `checkout_completed` |
| Sam 4 | 199 control + 201 buy_now | 99 × `checkout_completed` |

### What the experiment results said

From `GET .../experiments/<id>/results/`, in `results.json`:

| Scenario | Control | buy_now | Flagsmith's conclusion |
|---|---|---|---|
| Sam 1: flag typo | 0 exposures | 0 exposures | no data |
| Sam 2: event typo | 0/205 = 0.0% | 0/195 = 0.0% | no conversions at all |
| Sam 3: variant typo | 29/209 = 13.9% | 44/191 = 23.0% | **+66% lift, 96.6% chance to win** ⚠️ |
| Sam 4: correct | 37/199 = 18.6% | 62/201 = 30.8% | +66% lift, 98.5% chance to win ✅ |

### What each typo did

- **Flag name typo (Sam 1): no exposures, so the whole experiment is empty.**
  - The typo `checkout_button` happens to be **another real flag** in the project; it belongs to the Development
    experiment. So the SDK did *not* return `null`: it returned that flag's value, `control`.
  - That flag has no experiment in this environment, so no exposure was sent.
  - The conversions were stored but can't be attributed to anyone.
- **Event name typo (Sam 2): exposures fine, conversions invisible.**
  - The events **were sent and are stored**: 95 rows of `checkoutCompleted` in the database.
  - No metric uses that name, so the results show 0% for both groups.
- **Variant value typo (Sam 3): the most dangerous one.**
  - Exposures and conversions were all recorded "correctly", but nobody ever saw "Buy now", because the code
    compared against `'buy-now'`.
  - Both groups saw the same button, so any difference is pure chance. In this run, chance produced a gap that
    Flagsmith reported as a **66% lift with 96.6% chance to win**: a confident winner that no user ever saw.
    By my own calculation, a gap this big happens by luck only about 2% of the time. Most runs would show "no
    difference" instead, but either outcome is wrong: the real effect, shown in Sam 4, is never measured.
- **In none of the scenarios** did the SDK, the browser console or the server log an error or warning.

## Results with typed flags

`typed/gen-types.mjs` is a prototype of idea B. It reads the "Sam 4" environment through the API and writes
`typed/flagsmith.gen.d.ts`:

```ts
export interface FlagValues {
  checkout_button: 'control' | 'buy_now';
  checkout_button_copy: 'control' | 'buy_now';
}
export type ExperimentFlagName = 'checkout_button_copy';   // flags with an experiment in THIS environment
export type EventName = 'checkout_completed';              // from this environment's metrics
```

Sam's typo code (`typed/sam-typos.js`, plain JS with `// @ts-check`), checked with `npx tsc -p typed`:

```
sam-typos.js(6,43):  error TS2345: Argument of type '"checkout_button"' is not assignable to parameter of type '"checkout_button_copy"'.
sam-typos.js(10,22): error TS2345: Argument of type '"checkoutCompleted"' is not assignable to parameter of type '"checkout_completed"'.
sam-typos.js(14,16): error TS2367: This comparison appears to be unintentional because the types '"control" | "buy_now" | undefined' and '"buy-now"' have no overlap.
```

That's **3 of 3 typos caught**, with exit code 2. The correct code (`typed/sam-correct.js`) passes with exit code 0.
VS Code shows the same errors as red underlines while you type.

### A design lesson from the test

The first version of the generator typed `getExperimentFlag` with **every flag in the project**. It caught only
2 of 3 typos, because `checkout_button` is a real flag, so it was a "valid" name.

The fix: `getExperimentFlag` only accepts flags that have an **experiment in the chosen environment**. A typo that
happens to match some other flag is common in real projects (`checkout_button` next to `checkout_button_copy`),
so the generator needs this rule, and types must be generated **per environment**.

## Other findings

- **Metrics are per environment.** The generator has to be pointed at the environment that holds the experiment.
- **A load hiccup in the local server (open point).**
  - With 20 brand-new SDK clients starting at once, some `init()` calls stalled for more than 10 s.
  - In the first run, Node exited because a promise in scenario 4 never settled. That run's scenario 4 data was
    discarded: the environment was renamed "Sam debug (discard)" and scenario 4 was rerun in a fresh environment.
  - A plain failed request is handled correctly: tested against a closed port, `init()` rejects and calls `onError`.
  - The harness now runs 5 users at a time and counts any user that doesn't load within 15 s as "failed to load".
    In the final scenario 4 run, 0 of 400 failed.
  - The root cause of the stall wasn't found, and it doesn't affect the results above.

## How to reproduce

```sh
source ../flagsmith/flagsmith.env          # CLI credentials from the local setup
npm install
# one-time: the flag (project-level)
flagsmith feature create checkout_button_copy --value control --enabled
flagsmith feature variant add checkout_button_copy --value buy_now --key buy_now --weight 0
node setup.mjs                             # environments, warehouse, metric, experiment (reuses existing)
node simulate.mjs 400                      # or: node simulate.mjs 400 sam4
# wait about a minute
node results.mjs refresh                   # refresh is allowed once every 5 minutes per experiment
node typed/gen-types.mjs <environment key> && npx tsc -p typed
```

New users get new identifiers on each run, so rerunning adds data to the same experiments. To start clean, use new environments.

Experiments in the dashboard (project 1):
- [Sam 1](http://localhost:8000/project/1/environment/mp5cgpccYmYvBA3t65gWjh/experiments/2)
- [Sam 2](http://localhost:8000/project/1/environment/QWEGfRshR5eKxYAZ4xB5UC/experiments/3)
- [Sam 3](http://localhost:8000/project/1/environment/A65eGKBFnm3YqjmJCcJkua/experiments/4)
- [Sam 4](http://localhost:8000/project/1/environment/3e3iCVV2M3ze53o2H73xDs/experiments/6)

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
