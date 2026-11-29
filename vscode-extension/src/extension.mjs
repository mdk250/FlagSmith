// VS Code extension: underlines Flagsmith flag, variant and event names that don't exist in Flagsmith.
// The names come from the Flagsmith Admin API (read-only); the checks are in analyze.mjs.
import * as vscode from 'vscode';
import { analyze, DEFAULT_CLIENT_PATTERN } from './analyze.mjs';
import { CLOUD_API_URL, explainError, listEnvironments, listProjects, loadModel, normalizeApiUrl } from './flagsmith.mjs';
import { resolveApiKey } from './core/api.mjs';

const SECTION = 'flagsmithTyped';
const LANGUAGES = ['javascript', 'typescript', 'javascriptreact', 'typescriptreact'];
const SOURCE = 'Flagsmith';
const CACHE = 'flagsmithTyped.cache';
const PROMPT_DISMISSED = 'flagsmithTyped.connectPromptDismissed';
const secretName = (apiUrl) => `apiKey:${apiUrl}`;

export function activate(context) {
  const out = vscode.window.createOutputChannel('Flagsmith Typed');
  const diagnostics = vscode.languages.createDiagnosticCollection('flagsmith');
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  const findingsByUri = new Map();
  const pending = new Map();
  let model = null;        // names currently checked against
  let updatedAt = null;
  let lastError = null;
  let refreshing = null;   // in-flight refresh promise
  let timer = null;
  context.subscriptions.push(out, diagnostics, status);

  const config = () => vscode.workspace.getConfiguration(SECTION);
  const log = (line) => out.appendLine(`[${new Date().toLocaleTimeString()}] ${line}`);

  // ---- Where to connect: settings, then flagsmith.json (written by `flagsmith init`), then Flagsmith Cloud ----

  async function readProjectFile() {
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      try {
        const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, 'flagsmith.json'));
        return JSON.parse(Buffer.from(bytes).toString('utf8'));
      } catch { /* not there or not valid JSON: try the next folder */ }
    }
    return {};
  }

  async function connection() {
    const file = await readProjectFile();
    const apiUrl = normalizeApiUrl(config().get('apiUrl') || file.apiUrl || CLOUD_API_URL);
    const fromSettings = config().get('environments') ?? [];
    const environmentKeys = fromSettings.length ? fromSettings : [file.environment].filter(Boolean);
    const apiKey = (await context.secrets.get(secretName(apiUrl))) ?? resolveApiKey(apiUrl);
    return { apiUrl, environmentKeys, apiKey, file };
  }

  // ---- Status bar ----

  function renderStatus() {
    if (refreshing && !model) {
      status.text = '$(sync~spin) Flagsmith';
      status.tooltip = 'Loading flag, variant and event names from Flagsmith…';
      status.command = undefined;
    } else if (!model) {
      status.text = lastError ? '$(error) Flagsmith' : '$(plug) Flagsmith: Connect';
      status.tooltip = lastError ? `${lastError}\nClick to connect again.` : 'Connect to check flag, variant and event names.';
      status.command = `${SECTION}.connect`;
    } else {
      const envs = model.environments.map((e) => e.name).join(' + ');
      status.text = `${lastError ? '$(warning)' : '$(beaker)'} Flagsmith: ${envs}`;
      status.tooltip = [
        `${model.experimentFlags.length} experiment flag(s), ${model.events.length} event(s).`,
        `Names loaded ${updatedAt ? updatedAt.toLocaleString() : 'earlier'}.`,
        lastError ? `Last refresh failed (${lastError}); using the names loaded earlier.` : '',
        'Click to refresh.',
      ].filter(Boolean).join('\n');
      status.command = `${SECTION}.refresh`;
    }
    status.show();
  }

  // ---- Checking documents ----

  function checkDocument(doc) {
    if (!LANGUAGES.includes(doc.languageId)) return;
    const key = doc.uri.toString();
    if (!model || /[\\/]node_modules[\\/]/.test(doc.uri.fsPath)) {
      diagnostics.delete(doc.uri);
      findingsByUri.delete(key);
      return;
    }
    let findings;
    try {
      findings = analyze(doc.getText(), doc.fileName, model, { clientPattern: config().get('clientNamePattern') || DEFAULT_CLIENT_PATTERN });
    } catch (e) {
      log(`Could not check ${doc.fileName}: ${e.message}`);
      return;
    }
    const severity = config().get('severity') === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
    const items = findings.map((f) => ({ ...f, range: new vscode.Range(doc.positionAt(f.start), doc.positionAt(f.end)) }));
    findingsByUri.set(key, items);
    diagnostics.set(doc.uri, items.map((f) => {
      const d = new vscode.Diagnostic(f.range, f.message, severity);
      d.source = SOURCE;
      d.code = f.code;
      return d;
    }));
  }

  function checkSoon(doc) {
    const key = doc.uri.toString();
    clearTimeout(pending.get(key));
    pending.set(key, setTimeout(() => { pending.delete(key); checkDocument(doc); }, 250));
  }

  const checkAll = () => vscode.workspace.textDocuments.forEach(checkDocument);

  // ---- Loading names from Flagsmith ----

  function useCache(conn) {
    const cache = context.workspaceState.get(CACHE);
    if (!cache || cache.apiUrl !== conn.apiUrl || JSON.stringify(cache.environmentKeys) !== JSON.stringify(conn.environmentKeys)) return false;
    model = cache.model;
    updatedAt = new Date(cache.at);
    return true;
  }

  /** Resolves to false when there is nothing to connect to yet (no API key or environment). */
  function refresh({ manual = false } = {}) {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const conn = await connection();
      if (!conn.apiKey || !conn.environmentKeys.length) {
        model = null;
        lastError = null;
        return false;
      }
      if (!model) useCache(conn);
      renderStatus();
      try {
        model = await loadModel(conn);
        updatedAt = new Date();
        lastError = null;
        await context.workspaceState.update(CACHE, { apiUrl: conn.apiUrl, environmentKeys: conn.environmentKeys, model, at: updatedAt.toISOString() });
        log(`Loaded names from ${conn.apiUrl} (${model.environments.map((e) => e.name).join(', ')}): `
          + `experiment flags [${model.experimentFlags.join(', ')}], events [${model.events.join(', ')}]`);
        if (manual) vscode.window.setStatusBarMessage(`Flagsmith: names refreshed from ${model.environments.map((e) => e.name).join(' + ')}`, 3000);
      } catch (e) {
        lastError = explainError(e, conn.apiUrl);
        log(`Refresh failed: ${lastError}`);
        if (manual || !model) {
          // Not awaited: connect() starts its own refresh, which must not wait for this one.
          vscode.window.showErrorMessage(`Flagsmith: ${lastError}`, 'Connect', 'Show log').then((pick) => {
            if (pick === 'Connect') connect();
            if (pick === 'Show log') out.show();
          });
        }
      }
      return true;
    })().finally(() => {
      refreshing = null;
      renderStatus();
      checkAll();
    });
    return refreshing;
  }

  function restartTimer() {
    clearInterval(timer);
    const minutes = Number(config().get('refreshIntervalMinutes'));
    if (minutes > 0) timer = setInterval(() => refresh(), minutes * 60_000);
  }
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  // ---- Commands ----

  async function connect() {
    const current = await connection();
    const urlInput = await vscode.window.showInputBox({
      title: 'Flagsmith: Connect (1/3) - API URL',
      prompt: `Your Flagsmith server. Flagsmith Cloud is ${CLOUD_API_URL}; self-hosted is for example http://localhost:8000.`,
      value: current.apiUrl,
      ignoreFocusOut: true,
      validateInput: (v) => { try { normalizeApiUrl(v); return null; } catch { return 'Enter a URL such as https://api.flagsmith.com'; } },
    });
    if (urlInput === undefined) return;
    const apiUrl = normalizeApiUrl(urlInput);

    let apiKey = (await context.secrets.get(secretName(apiUrl))) ?? resolveApiKey(apiUrl);
    let projects;
    for (;;) {
      if (!apiKey) {
        apiKey = (await vscode.window.showInputBox({
          title: 'Flagsmith: Connect (2/3) - API key',
          prompt: 'An organisation API key (Flagsmith > Organisation settings > API Keys). Stored in VS Code\'s secret storage, never in your files.',
          password: true,
          ignoreFocusOut: true,
        }))?.trim();
        if (!apiKey) return;
      }
      try {
        projects = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Flagsmith: checking the API key…' },
          () => listProjects({ apiUrl, apiKey }));
        break;
      } catch (e) {
        const again = await vscode.window.showErrorMessage(`Flagsmith: ${explainError(e, apiUrl)}`, 'Try again');
        if (again !== 'Try again') return;
        apiKey = null;
      }
    }
    if (!projects.length) { vscode.window.showErrorMessage('Flagsmith: this API key can see no projects.'); return; }

    const project = projects.length === 1 ? projects[0] : (await vscode.window.showQuickPick(
      projects.map((p) => ({ label: p.name, description: `project ${p.id}`, p })),
      { title: 'Flagsmith: Connect (3/3) - project', ignoreFocusOut: true },
    ))?.p;
    if (!project) return;

    const envs = await listEnvironments({ apiUrl, apiKey, projectId: project.id });
    if (!envs.length) { vscode.window.showErrorMessage(`Flagsmith: project "${project.name}" has no environments.`); return; }
    let environmentKeys;
    if (envs.length === 1) {
      environmentKeys = [envs[0].api_key];
    } else {
      const picked = await vscode.window.showQuickPick(
        envs.map((e) => ({ label: e.name, description: e.api_key, picked: current.environmentKeys.includes(e.api_key), key: e.api_key })),
        { title: `Flagsmith: Connect (3/3) - environment(s) of "${project.name}" your code runs in (Space to select, Enter to confirm)`, canPickMany: true, ignoreFocusOut: true },
      );
      if (!picked?.length) return;
      environmentKeys = picked.map((p) => p.key);
    }

    await context.secrets.store(secretName(apiUrl), apiKey);
    // Only write settings that differ from flagsmith.json, so a repo that has one stays clean.
    const target = vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    const fileUrl = current.file.apiUrl ? normalizeApiUrl(current.file.apiUrl) : CLOUD_API_URL;
    const sameEnv = environmentKeys.length === 1 && environmentKeys[0] === current.file.environment;
    await config().update('apiUrl', apiUrl === fileUrl ? undefined : apiUrl, target);
    await config().update('environments', sameEnv ? undefined : environmentKeys, target);

    if (refreshing) await refreshing; // a refresh with the old settings may still be running
    model = null;
    await refresh();
    if (model) {
      vscode.window.showInformationMessage(`Flagsmith: connected to ${model.environments.map((e) => e.name).join(' + ')}. `
        + `Checking ${model.experimentFlags.length} experiment flag(s) and ${model.events.length} event(s).`);
    }
  }

  async function disconnect() {
    const { apiUrl } = await connection();
    await context.secrets.delete(secretName(apiUrl));
    await context.workspaceState.update(CACHE, undefined);
    await context.workspaceState.update(PROMPT_DISMISSED, undefined);
    model = null;
    lastError = null;
    diagnostics.clear();
    findingsByUri.clear();
    renderStatus();
    vscode.window.showInformationMessage(`Flagsmith: forgot the API key for ${apiUrl} and the loaded names.`);
  }

  function showNames() {
    if (!model) { out.appendLine('Not connected. Run "Flagsmith: Connect".'); out.show(); return; }
    out.appendLine('');
    out.appendLine(`Valid names for ${model.environments.map((e) => `"${e.name}"`).join(', ')}:`);
    for (const name of model.experimentFlags) {
      const def = model.flags[name];
      out.appendLine(`  experiment flag  ${name}: ${def?.kind === 'literal' ? def.values.map((v) => JSON.stringify(v)).join(' | ') : '(any value)'}`);
    }
    for (const name of Object.keys(model.flags).filter((n) => !model.experimentFlags.includes(n))) {
      out.appendLine(`  flag             ${name} (no active experiment)`);
    }
    for (const e of model.events) out.appendLine(`  event            ${e}`);
    out.show();
  }

  // ---- Quick fix: "Change to 'checkout_button'" ----

  const quickFixes = {
    provideCodeActions(doc, _range, ctx) {
      const items = findingsByUri.get(doc.uri.toString()) ?? [];
      return ctx.diagnostics.filter((d) => d.source === SOURCE).flatMap((d) => {
        const f = items.find((i) => i.range.isEqual(d.range) && i.message === d.message);
        if (!f?.replacement) return [];
        const action = new vscode.CodeAction(`Change to ${f.replacement}`, vscode.CodeActionKind.QuickFix);
        action.edit = new vscode.WorkspaceEdit();
        action.edit.replace(doc.uri, f.range, f.replacement);
        action.diagnostics = [d];
        action.isPreferred = true;
        return [action];
      });
    },
  };

  // ---- Wiring ----

  context.subscriptions.push(
    vscode.commands.registerCommand(`${SECTION}.connect`, connect),
    vscode.commands.registerCommand(`${SECTION}.refresh`, async () => { if (await refresh({ manual: true }) === false) await connect(); }),
    vscode.commands.registerCommand(`${SECTION}.disconnect`, disconnect),
    vscode.commands.registerCommand(`${SECTION}.showNames`, showNames),
    vscode.languages.registerCodeActionsProvider(LANGUAGES, quickFixes, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.workspace.onDidOpenTextDocument(checkDocument),
    vscode.workspace.onDidChangeTextDocument((e) => checkSoon(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => { diagnostics.delete(doc.uri); findingsByUri.delete(doc.uri.toString()); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration(SECTION)) return;
      if (e.affectsConfiguration(`${SECTION}.refreshIntervalMinutes`)) restartTimer();
      if (e.affectsConfiguration(`${SECTION}.apiUrl`) || e.affectsConfiguration(`${SECTION}.environments`)) { model = null; refresh(); } else checkAll();
    }),
  );
  const watcher = vscode.workspace.createFileSystemWatcher('**/flagsmith.json');
  const onProjectFile = () => { model = null; refresh(); };
  context.subscriptions.push(watcher, watcher.onDidChange(onProjectFile), watcher.onDidCreate(onProjectFile), watcher.onDidDelete(onProjectFile));

  // Start: show cached names immediately, then load fresh ones.
  (async () => {
    const conn = await connection();
    if (conn.apiKey && conn.environmentKeys.length) {
      if (useCache(conn)) checkAll();
      renderStatus();
      await refresh();
    } else {
      renderStatus();
      if (!context.workspaceState.get(PROMPT_DISMISSED)) {
        const pick = await vscode.window.showInformationMessage(
          'Flagsmith Typed: connect to Flagsmith to underline mistyped flag, variant and event names.', 'Connect', 'Not now');
        if (pick === 'Connect') await connect();
        else if (pick === 'Not now') await context.workspaceState.update(PROMPT_DISMISSED, true);
      }
    }
    restartTimer();
  })();
}

export function deactivate() {}
