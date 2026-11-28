// Runs inside a real VS Code with the extension loaded (started by run.mjs).
const vscode = require('vscode');
const assert = require('node:assert/strict');

async function waitFor(what, fn, ms = 60000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

const ours = (uri) => vscode.languages.getDiagnostics(uri).filter((d) => d.source === 'Flagsmith');

exports.run = async () => {
  const [folder] = vscode.workspace.workspaceFolders;
  const uri = vscode.Uri.joinPath(folder.uri, 'checkout.js');
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc);

  // 1. The three typos are underlined (names loaded from the real Flagsmith), nothing else.
  const found = await waitFor('3 Flagsmith diagnostics', () => (ours(uri).length >= 3 ? ours(uri) : null));
  const byLine = found.map((d) => [d.range.start.line + 1, d.code, doc.getText(d.range)]).sort((a, b) => a[0] - b[0]);
  console.log('  diagnostics:', JSON.stringify(byLine));
  assert.deepEqual(byLine, [
    [5, 'unknown-flag', "'checkout-button'"],
    [7, 'unknown-variant', "'buy-now'"],
    [8, 'unknown-event', "'checkoutCompleted'"],
  ]);
  assert.ok(found.every((d) => d.severity === vscode.DiagnosticSeverity.Error));

  // 2. Each one has a quick fix; applying them all leaves the file clean.
  for (let i = 0; i < 3; i++) {
    const [d] = ours(uri);
    const actions = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', uri, d.range);
    const fix = actions.find((a) => a.title.startsWith('Change to'));
    assert.ok(fix, `quick fix for ${doc.getText(d.range)}`);
    console.log(`  quick fix: ${doc.getText(d.range)} -> ${fix.title}`);
    assert.ok(await vscode.workspace.applyEdit(fix.edit));
    await waitFor('the fixed diagnostic to disappear', () => ours(uri).length === 2 - i);
  }
  const text = doc.getText();
  assert.match(text, /getExperimentFlag\('checkout_button'\);\s+\/\/ Sam 1/);
  assert.match(text, /=== 'buy_now' \? 'Buy now'/);
  assert.match(text, /trackEvent\('checkout_completed'\);\s+\/\/ Sam 2/);

  // 3. Typing a new typo is caught again.
  const editor = vscode.window.activeTextEditor;
  await editor.edit((e) => e.insert(new vscode.Position(doc.lineCount - 1, 0), "flagsmith.trackEvent('checkout-complete');\n"));
  const again = await waitFor('the typed typo', () => ours(uri).find((d) => d.code === 'unknown-event'));
  assert.match(again.message, /Did you mean 'checkout_completed'\?/);
  console.log(`  typed typo: ${again.message}`);

  // 4. The other commands run.
  await vscode.commands.executeCommand('flagsmithTyped.showNames');
  await vscode.commands.executeCommand('flagsmithTyped.refresh');
};
