# Checkout A/B test demo

A one-page shop that runs a Flagsmith experiment on its checkout button:

| | |
|---|---|
| Flag | `checkout_button`: `control` shows "Proceed to checkout", `buy_now` shows "Buy now" |
| Exposure | sent by `getExperimentFlag('checkout_button')` when the button is rendered |
| Conversion | `trackEvent('checkout_completed')` when you click the button |
| Experiment | "Checkout button copy" in the **Development** environment, 100% of users, 50/50 split |

## Run it

You need Node 20 or newer and the local Flagsmith running in Docker (`docker compose up -d` in `flagsmith/`).

```sh
npm install                          # once, from the repo root
cp demo/config.example.js demo/config.js   # once; set the Development client-side key
npm run demo
```

Open <http://localhost:5173/>. Use `PORT=5174 npm run demo` if 5173 is taken.

`demo/config.js` is git-ignored. For this local setup the Development key is `jwcKPPmQVyrYyYUQcrHss5`.

## Try it

1. The page identifies you with a random user ID and shows the button for your variant. The ID and variant are
   at the bottom of the card. Loading the page records one exposure.
2. Click the button to record a conversion (`checkout_completed`).
3. Click **New visitor** to become a new user. You'll land in either variant, about half the time each.
4. Repeat a few times, converting on some visits and not on others.

Open the experiment in the dashboard: <http://localhost:8000/project/1/environment/jwcKPPmQVyrYyYUQcrHss5/experiments/20>.
Events take about a minute to arrive. Results can be refreshed once every 5 minutes per experiment.

## Start over

The experiment was last reset on 2026-11-28 and is now experiment 20. To reset it again, run:

```sh
npm run demo:reset
```

This pauses and deletes the experiment, creates it again with the same settings and starts it. It then clears
the environment's stored events (through `docker exec` into the Postgres container), checks that the flag is
served through the new experiment and updates the dashboard link above. It reads the API key from
`flagsmith/flagsmith.env`, so there's nothing to `source` first. Afterwards, click **New visitor** in the demo.

The demo needs no change after a reset. It finds the experiment through the environment key in `config.js`
and the flag name `checkout_button`, not through the experiment's ID. Only the dashboard link above changes.
