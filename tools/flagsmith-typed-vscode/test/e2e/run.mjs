// End-to-end test: starts a real VS Code (downloaded into .vscode-test/) with this extension,
// in a temporary workspace that has a flagsmith.json and a file with Sam's typos.
//
// Needs a running Flagsmith and an organisation API key in the environment, as for the CLI:
//   FLAGSMITH_API_URL                      default http://localhost:8000
//   FLAGSMITH_API_KEY_<host>_<port> or FLAGSMITH_API_KEY
//   FLAGSMITH_TEST_ENVIRONMENT             environment key with an active experiment;
//                                          default: "environment" from the repo's flagsmith.json
import { runTests } from '@vscode/test-electron';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveApiKey } from '../../../flagsmith-typed/src/api.mjs';
import { normalizeApiUrl } from '../../src/flagsmith.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const extensionRoot = resolve(here, '../..');
const apiUrl = normalizeApiUrl(process.env.FLAGSMITH_API_URL ?? 'http://localhost:8000');
const apiKey = resolveApiKey(apiUrl);
const repoConfig = resolve(extensionRoot, '../../flagsmith.json');
const environment = process.env.FLAGSMITH_TEST_ENVIRONMENT
  ?? (existsSync(repoConfig) ? JSON.parse(readFileSync(repoConfig, 'utf8')).environment : undefined);

if (!apiKey || !environment) {
  console.error(`e2e: needs an API key for ${apiUrl} and an environment key (see the top of test/e2e/run.mjs).`);
  process.exit(2);
}

const workspace = mkdtempSync(join(tmpdir(), 'flagsmith-typed-e2e-'));
writeFileSync(join(workspace, 'flagsmith.json'), JSON.stringify({ apiUrl, environment }, null, 2));
copyFileSync(join(here, 'fixtures/checkout.js'), join(workspace, 'checkout.js'));

// The key reaches the extension the same way as for the CLI: through the environment.
const keyVar = `FLAGSMITH_API_KEY_${new URL(apiUrl).hostname}_${new URL(apiUrl).port || (apiUrl.startsWith('https') ? '443' : '80')}`.replace(/[^A-Za-z0-9_]/g, '_');
try {
  await runTests({
    extensionDevelopmentPath: extensionRoot,
    extensionTestsPath: join(here, 'suite.cjs'),
    launchArgs: [workspace, '--disable-extensions', '--skip-welcome', '--skip-release-notes'],
    extensionTestsEnv: { [keyVar]: apiKey },
  });
  console.log('e2e: passed');
} catch (e) {
  console.error(`e2e: FAILED (${e.message ?? e})`);
  process.exitCode = 1;
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
