# Flagsmith Typed: catch wrong experiment names in VS Code

A VS Code extension that underlines mistyped Flagsmith **flag names, event names and variant names** while you
type, and offers a one-click fix.

## The problem

In a Flagsmith experiment, your code and Flagsmith each keep their own copy of the names, such as
`checkout_button`, `buy_now` and `checkout_completed`. Nothing checks that they match. A typo gives no error and
no warning. The experiment keeps running, and you only find out when the results are empty or wrong:

| Typo | Example | What happens to the experiment |
|---|---|---|
| **Wrong flag name** | `getExperimentFlag('checkout-button')` | The flag isn't found. Every user sees the default, nobody is enrolled, and there are no results. |
| **Wrong event name** | `trackEvent('checkoutCompleted')` | Users see the right variant, but no conversion is counted. Both groups show 0%. |
| **Wrong variant name** | `flag.value === 'buy-now'` | The comparison is never true, so nobody sees the new variant. Both groups are still enrolled, so the results compare two identical groups and can point the wrong way. |

[sam-story/](sam-story/README.md) runs all three typos against a real Flagsmith and shows the results.

The extension loads the real names from your Flagsmith and underlines every name that doesn't exist:

> 'checkout-button' is not a flag in this Flagsmith project, so this always returns null. Did you mean 'checkout_button'?

Press `Ctrl+.` (or click the light bulb) and choose **Change to 'checkout_button'** to fix it. It works in
JavaScript, TypeScript, JSX and TSX files. Your project doesn't need any setup.

## Install

You need VS Code 1.90 or newer, a Flagsmith server (Cloud or self-hosted) with an experiment, and an
**organisation API key** (in Flagsmith: *Organisation settings*, then *API Keys*).

1. Download [vscode-extension/flagsmith-typed-vscode-0.1.0.vsix](vscode-extension/flagsmith-typed-vscode-0.1.0.vsix).
2. Install it in VS Code with **either**:
   - Extensions view, then the `...` menu, then **Install from VSIX...**, and pick the file.
   - `code --install-extension flagsmith-typed-vscode-0.1.0.vsix` in a terminal.
3. Open a JavaScript or TypeScript file and click **Connect** (or run **Flagsmith: Connect** from the Command
   Palette, `Ctrl+Shift+P`):
   1. **API URL:** press Enter for Flagsmith Cloud, or type your own server, for example `http://localhost:8000`.
   2. **API key:** paste your organisation API key. It is stored in VS Code's secret storage, never in your files.
   3. **Environment:** pick the environment your code runs in.

The status bar now shows **Flagsmith: _your environment_**, and wrong names are underlined. The names are
reloaded from Flagsmith every 5 minutes.

To remove the stored API key, run **Flagsmith: Disconnect** before uninstalling the extension.

To build the `.vsix` yourself (Node.js 20 or newer): `npm install`, then `npm run package`, in
[vscode-extension/](vscode-extension/).
