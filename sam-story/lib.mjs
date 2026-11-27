// Shared helpers. Auth comes from the CLI credentials: `source ../flagsmith/flagsmith.env`.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export const API = process.env.FLAGSMITH_API_URL ?? 'http://localhost:8000';
const KEY = process.env.FLAGSMITH_API_KEY_localhost_8000;
if (!KEY) {
  console.error('FLAGSMITH_API_KEY_localhost_8000 is not set. Run: source ../flagsmith/flagsmith.env');
  process.exit(1);
}

export async function api(method, path, body) {
  const res = await fetch(`${API}/${path.replace(/^\//, '')}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Api-Key ${KEY}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> HTTP ${res.status}: ${text}`);
    err.status = res.status;
    throw err;
  }
  return json;
}
export const list = (j) => (Array.isArray(j) ? j : j.results);

// Names exactly as in Sam's story.
export const FLAG = 'checkout_button_copy';
export const VARIANT = 'buy_now';
export const EVENT = 'checkout_completed';

export const SCENARIOS = [
  { id: 'sam1', env: 'Sam 1 - flag name typo' },
  { id: 'sam2', env: 'Sam 2 - event name typo' },
  { id: 'sam3', env: 'Sam 3 - variant value typo' },
  { id: 'sam4', env: 'Sam 4 - correct code' },
];

const STATE = new URL('./state.json', import.meta.url);
export const loadState = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {});
export const saveState = (s) => writeFileSync(STATE, JSON.stringify(s, null, 2) + '\n');
