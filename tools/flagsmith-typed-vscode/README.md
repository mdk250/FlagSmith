# Flagsmith Typed for VS Code

Underlines mistyped Flagsmith **experiment flag names, variant values and event names** while you type, and
offers a one-click fix. The valid names are loaded from your Flagsmith server, so there is nothing to generate
or configure in your project.

> Unofficial: built on the [flagsmith-typed](../flagsmith-typed/README.md) tool in this repository; not made by Flagsmith.

## What it catches

A typo in any of these names produces no error at runtime. The experiment quietly collects wrong or empty
results ([why that matters](../../sam-story/README.md)). The extension shows them as errors instead:

| Mistake | Example | What you see |
|---|---|---|
| Flag name doesn't exist | `getExperimentFlag('checkout-button')` | *'checkout-button' is not a flag in this Flagsmith project, so this always returns null. Did you mean 'checkout_button'?* |
| Flag has no active experiment | `getExperimentFlag('dark_mode')` | *'dark_mode' has no active experiment in environment "Development", so no exposure is recorded.* |
| Variant value doesn't exist | `flag?.value === 'buy-now'` | *'buy-now' is not a variant of 'checkout_button' ('buy_now', 'control'), so this comparison is never true. Did you mean 'buy_now'?* |
| Event has no experiment metric | `trackEvent('checkoutCompleted')` | *Event 'checkoutCompleted' matches no experiment metric in environment "Development", so these conversions are not counted. Did you mean 'checkout_completed'?* |

When there is a likely intended name, **Quick Fix** (`Ctrl+.`, or the light bulb) offers *Change to 'checkout_button'*.

It works in JavaScript, TypeScript, JSX and TSX files. You don't need `// @ts-check`, a `tsconfig.json` or
generated files.

## Install

The extension isn't on the Marketplace. Install it from the `.vsix` file:

1. Build the file (once): in this folder, run `npm install`, then `npm run package`.
   This creates `flagsmith-typed-vscode-0.1.0.vsix`.
2. Install it with **either**:
   - `code --install-extension flagsmith-typed-vscode-0.1.0.vsix`
   - In VS Code: Extensions view, then `...` menu, then **Install from VSIX...**, and pick the file.

To share it with your team, send them the `.vsix` file. They don't need to build anything.

## Connect (once per workspace)

When you open a JavaScript or TypeScript file, the extension asks you to connect. You can also run
**Flagsmith: Connect** from the Command Palette (`Ctrl+Shift+P`), or click **Flagsmith: Connect** in the status bar.

1. **API URL:** press Enter for Flagsmith Cloud (`https://api.flagsmith.com`), or type your self-hosted server,
   for example `http://localhost:8000`.
2. **API key:** paste an **organisation API key** (Flagsmith, then *Organisation settings*, then *API Keys*).
   The extension only reads with it. On self-hosted Flagsmith without RBAC (Enterprise), only admin keys can be
   created.
3. **Environment:** pick the environment(s) your code runs in. If the key can see only one project, it is
   picked for you. If you pick several environments, a name must be valid in **all** of them.

That's it. The status bar shows **Flagsmith: Development** and wrong names are underlined.

If your repository has a `flagsmith.json` (written by `flagsmith init`), its `apiUrl` and `environment` are
used and already filled in, so you only paste the key.

### Where things are stored

| What | Where |
|---|---|
| API key | VS Code's secret storage (your operating system's keychain). Never in your files. |
| API URL and environment(s) | Workspace settings (`.vscode/settings.json`), **only** if they differ from `flagsmith.json` |
| The names last loaded | VS Code's workspace storage, so checks keep working offline |

An API key in the environment (`FLAGSMITH_API_KEY_<host>_<port>` or `FLAGSMITH_API_KEY`, as for the
Flagsmith CLI) is also picked up. In that case there is no key to paste.

## Day to day

The names are reloaded on start and every 5 minutes, so a new experiment, variant or metric in Flagsmith is
picked up by itself. The status bar shows the state:

| Status bar | Meaning | Click to |
|---|---|---|
| `Flagsmith: Connect` | Not connected yet | Connect |
| `Flagsmith: Development` | Checking against the names of "Development". The tooltip shows how many and when they were loaded | Refresh now |
| `⚠ Flagsmith: Development` | The last refresh failed (for example Flagsmith is offline); still checking with the names loaded earlier | Refresh now |
| `⊗ Flagsmith` | Couldn't load names and has none from earlier | Connect again |

### Commands

| Command | What it does |
|---|---|
| **Flagsmith: Connect** | Choose the server, key and environment(s). Run it again to switch environment |
| **Flagsmith: Refresh names** | Reload the names from Flagsmith now |
| **Flagsmith: Show valid names** | List the experiment flags, their variants and the events in the *Flagsmith Typed* output panel |
| **Flagsmith: Disconnect (forget API key)** | Remove the stored key and the loaded names |

### Settings

| Setting | Default | |
|---|---|---|
| `flagsmithTyped.apiUrl` | `""` | Flagsmith API URL. Empty: from `flagsmith.json`, otherwise Flagsmith Cloud |
| `flagsmithTyped.environments` | `[]` | Environment key(s). Empty: from `flagsmith.json` |
| `flagsmithTyped.severity` | `"error"` | `"error"` or `"warning"` |
| `flagsmithTyped.refreshIntervalMinutes` | `5` | `0` reloads only on start and with *Refresh names* |
| `flagsmithTyped.clientNamePattern` | `"flagsmith\|^fs$\|^sdk$"` | Which variables are the Flagsmith client, for `trackEvent`, `getValue` and `hasFeature` (see below) |

## Exactly what is checked

| Code | Checked against |
|---|---|
| `x.getExperimentFlag('name')`, `x.trackExposureEvent('name')` (any receiver) | Flags with a created, running or paused experiment |
| `flagsmith.trackEvent('event')` | Event names of the experiment metrics |
| `flagsmith.getValue('name')`, `flagsmith.hasFeature('name')` | All flags in the project |
| `flag.value === 'variant'` (also `!==`, `==`, `!=`, either side) | The experiment's control value and variants |
| `switch (flag.value) { case 'variant': }` | Same |
| `flag?.value ?? 'control'` | Same (the fallback value) |

A "flag value" is recognised when it comes straight from `getExperimentFlag('name')?.value`, or through
variables in the same file:

```js
const flag = flagsmith.getExperimentFlag('checkout_button');   // flag
const variant = flag?.value ?? 'control';                       // its value
const { value } = flagsmith.getExperimentFlag('checkout_button');
if (variant === 'buy-now') {}                                   // underlined
```

`trackEvent`, `getValue` and `hasFeature` are common method names in other libraries too. They are only
checked when the receiver's name matches `flagsmithTyped.clientNamePattern`, so `analytics.trackEvent('page_view')`
is left alone. Files under `node_modules` are skipped.

## Limits

- **Only literal names are checked.** `getExperimentFlag(name)` or `trackEvent(EVENTS.checkout)` can't be
  checked. The ESLint rule in [flagsmith-typed](../flagsmith-typed/README.md) can require literals.
- **Variants are followed within one file only, and scopes are not tracked.** A flag value that is passed to
  another function or file isn't followed. A variable name that is declared more than once with different
  meanings (or reused as a parameter) is skipped, to avoid false errors.
- **Only the JavaScript client SDK's method names are recognised.** React hooks (`useFlags`) and the server-side
  SDKs (`getEnvironmentFlags()`, `getIdentityFlags()`) are not, yet.
- **Only people who use VS Code with the extension are covered.** Commits and CI are not. Keep the
  [flagsmith-typed](../flagsmith-typed/README.md) pre-commit hook and CI check for that. Both use the same rules.
- The names are a snapshot from the last refresh (at most 5 minutes old by default).

## How it works

```
Flagsmith Admin API ──(read-only GETs)──> valid names ──> analyzer ──> underlines + quick fixes
   environment, features,                 (cached)        (TypeScript
   experiments, metrics                                    parser)
```

1. **Loading names:** [src/flagsmith.mjs](src/flagsmith.mjs) uses the flagsmith-typed core modules
   (`api.mjs`, `model.mjs`), the same code the CLI generator uses. So the extension and the generated types
   always agree on what is valid.
2. **Checking a file:** [src/analyze.mjs](src/analyze.mjs) parses the file with the TypeScript parser (also for
   JavaScript), finds the calls and comparisons listed above, and compares their literals with the valid names.
   Suggestions come from the core's `suggest.mjs`. It has no VS Code dependency, so it is unit tested directly.
3. **Showing results:** [src/extension.mjs](src/extension.mjs) re-checks a file 250 ms after you stop typing,
   and every open file after each refresh. It shows the results as diagnostics with a quick fix.

## Development

| Path | Purpose |
|---|---|
| `src/extension.mjs` | VS Code wiring: Connect, secret storage, status bar, diagnostics, quick fixes |
| `src/analyze.mjs` | Finds wrong names in source text (pure) |
| `src/flagsmith.mjs` | Admin API calls, via `../flagsmith-typed/src` |
| `build.mjs` | Bundles everything (including TypeScript) into `dist/extension.cjs` with esbuild |
| `test/*.test.mjs` | Offline unit tests |
| `test/live/` | Tests the API calls against a running Flagsmith |
| `test/e2e/` | Starts a real VS Code with the extension against a running Flagsmith |

```sh
npm install
npm test                 # offline unit tests
npm run build            # dist/extension.cjs (with source map)
npm run package          # minified build + flagsmith-typed-vscode-0.1.0.vsix
```

The live and end-to-end tests need a running Flagsmith and an organisation API key in the environment
(`FLAGSMITH_API_KEY_<host>_<port>` or `FLAGSMITH_API_KEY`; in this repo: `source ../../flagsmith/flagsmith.env`):

```sh
npm run test:live        # projects, environments and names load for every environment
npm run test:e2e         # downloads VS Code into .vscode-test/ (first run only), opens a file with the three
                         # typos, checks the underlines, applies the quick fixes and types a new typo
```

The end-to-end test uses the environment from the repository's `flagsmith.json`, or `FLAGSMITH_TEST_ENVIRONMENT`.

To try changes by hand without installing, run `npm run build`, then start VS Code with the extension loaded
from source:

```sh
code --extensionDevelopmentPath="$PWD" ../..
```

### Publishing to the Marketplace

1. Create a publisher on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage) and put its
   ID in `package.json` (`"publisher"`, now `"local"`).
2. Add a `LICENSE` file and an icon. Then remove `--skip-license` from the `package` script. The README's
   relative links are turned into links to the GitHub repository in `"repository"`, so they only work if that
   repository is public.
3. `npx vsce login <publisher>`, then `npx vsce publish --no-dependencies`.
   For Cursor and VSCodium, also publish to [Open VSX](https://open-vsx.org) with `npx ovsx publish`.
