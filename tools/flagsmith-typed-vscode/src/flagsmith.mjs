// Talks to the Flagsmith Admin API (read-only GETs) through the flagsmith-typed core modules.
import { createClient } from '../../flagsmith-typed/src/api.mjs';
import { fetchEnvironment, buildEnvironmentModel, mergeModels, normalize } from '../../flagsmith-typed/src/model.mjs';

export const CLOUD_API_URL = 'https://api.flagsmith.com';

/**
 * Accepts what people paste: "localhost:8000", "http://localhost:8000/", or the SDK URL
 * "http://localhost:8000/api/v1/". Returns the base URL the Admin API paths are appended to.
 */
export function normalizeApiUrl(input) {
  let url = String(input ?? '').trim();
  if (!url) return CLOUD_API_URL;
  if (!/^https?:\/\//i.test(url)) url = `${/^(localhost|127\.|\[::1\])/i.test(url) ? 'http' : 'https'}://${url}`;
  const u = new URL(url);
  return `${u.origin}${u.pathname.replace(/\/+$/, '').replace(/\/api(\/v1)?$/i, '')}`;
}

/** Turns API errors into something a person can act on. */
export function explainError(e, apiUrl) {
  const m = String(e?.message ?? e);
  if (/HTTP 40[13]/.test(m)) return `Flagsmith at ${apiUrl} rejected the API key. Use an organisation API key (Organisation settings > API Keys).`;
  if (/HTTP 404/.test(m) && /environments\//.test(m)) return `An environment key was not found at ${apiUrl}. Run "Flagsmith: Connect" to pick the environment again.`;
  return m;
}

export function listProjects({ apiUrl, apiKey, fetchImpl }) {
  return createClient({ apiUrl, apiKey, fetchImpl }).getAll('api/v1/projects/');
}

export function listEnvironments({ apiUrl, apiKey, projectId, fetchImpl }) {
  return createClient({ apiUrl, apiKey, fetchImpl }).getAll(`api/v1/environments/?project=${encodeURIComponent(projectId)}`);
}

/** The valid names for code that runs in ALL of the given environments. */
export async function loadModel({ apiUrl, apiKey, environmentKeys, fetchImpl }) {
  const client = createClient({ apiUrl, apiKey, fetchImpl });
  const models = await Promise.all(environmentKeys.map(async (key) => buildEnvironmentModel(await fetchEnvironment(client, key))));
  return normalize(mergeModels(models));
}
