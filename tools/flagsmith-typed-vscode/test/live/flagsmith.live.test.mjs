// Against a running Flagsmith: the API calls the "Flagsmith: Connect" picker and the refresh make.
// Needs FLAGSMITH_API_URL (default http://localhost:8000) and an organisation API key in
// FLAGSMITH_API_KEY_<host>_<port> or FLAGSMITH_API_KEY. Skipped when there is no key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiKey } from '../../../flagsmith-typed/src/api.mjs';
import { listProjects, listEnvironments, loadModel, normalizeApiUrl } from '../../src/flagsmith.mjs';

const apiUrl = normalizeApiUrl(process.env.FLAGSMITH_API_URL ?? 'http://localhost:8000');
const apiKey = resolveApiKey(apiUrl);
const skip = apiKey ? false : `no API key for ${apiUrl} in the environment`;

test('lists projects and environments, then loads the names of every environment', { skip }, async () => {
  const projects = await listProjects({ apiUrl, apiKey });
  assert.ok(projects.length > 0, 'the key sees at least one project');
  for (const p of projects) {
    const envs = await listEnvironments({ apiUrl, apiKey, projectId: p.id });
    assert.ok(envs.every((e) => typeof e.name === 'string' && typeof e.api_key === 'string'));
    for (const e of envs) {
      const model = await loadModel({ apiUrl, apiKey, environmentKeys: [e.api_key] });
      assert.equal(model.environments[0].name, e.name);
      console.log(`  ${p.name} / ${e.name}: flags [${model.experimentFlags}] events [${model.events}]`);
    }
  }
});

test('a wrong API key is rejected with HTTP 401/403', { skip }, async () => {
  await assert.rejects(listProjects({ apiUrl, apiKey: 'not-a-real-key' }), /HTTP 40[13]/);
});
