// Minimal Flagsmith Admin API client. Read-only: only GET requests are made.
//
// Configuration (same as the Flagsmith CLI):
//   FLAGSMITH_API_URL                       e.g. http://localhost:8000 (default: flagsmith.json apiUrl, then Cloud)
//   FLAGSMITH_API_KEY_<host>_<port>         host-scoped organisation API key (what the CLI writes for self-hosted)
//   FLAGSMITH_API_KEY                       fallback
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export class UnreachableError extends Error {}

/** Reads flagsmith.json (written by `flagsmith init`) from the working directory, if present. */
export function readProjectConfig(cwd = process.cwd()) {
  const p = resolve(cwd, 'flagsmith.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
}

export function resolveApiUrl(config = readProjectConfig()) {
  return (process.env.FLAGSMITH_API_URL ?? config.apiUrl ?? 'https://api.flagsmith.com').replace(/\/+$/, '');
}

/** The CLI stores self-hosted keys per host, e.g. FLAGSMITH_API_KEY_localhost_8000. */
export function resolveApiKey(apiUrl) {
  const u = new URL(apiUrl);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const scoped = `FLAGSMITH_API_KEY_${u.hostname}_${port}`.replace(/[^A-Za-z0-9_]/g, '_');
  return process.env[scoped] ?? process.env.FLAGSMITH_API_KEY ?? null;
}

export function createClient({ apiUrl = resolveApiUrl(), apiKey = resolveApiKey(apiUrl), fetchImpl = fetch } = {}) {
  if (!apiKey) {
    throw new Error(`No API key found for ${apiUrl}. Load the CLI credentials first (e.g. source flagsmith/flagsmith.env).`);
  }
  async function get(pathOrUrl) {
    const url = /^https?:/.test(pathOrUrl) ? pathOrUrl : `${apiUrl}/${pathOrUrl.replace(/^\/+/, '')}`;
    let res;
    try {
      res = await fetchImpl(url, { headers: { Authorization: `Api-Key ${apiKey}`, Accept: 'application/json' } });
    } catch (e) {
      throw new UnreachableError(`Flagsmith is not reachable at ${apiUrl} (${e.cause?.code ?? e.message}).`);
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text);
  }
  /** Follows DRF-style pagination (`next`) and returns all results. Also accepts plain arrays. */
  async function getAll(path) {
    const out = [];
    let next = path;
    while (next) {
      const page = await get(next);
      if (Array.isArray(page)) return page;
      out.push(...page.results);
      next = page.next;
    }
    return out;
  }
  return { apiUrl, get, getAll };
}
