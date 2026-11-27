import { readFileSync } from 'node:fs';
import { buildEnvironmentModel } from '../src/model.mjs';

export const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
export const modelOf = (name) => buildEnvironmentModel(fixture(name));

/** A fake Flagsmith SDK: records calls, returns canned flags. */
export function fakeSdk(flags = {}) {
  const calls = [];
  return {
    calls,
    getExperimentFlag(name) { calls.push(['getExperimentFlag', name]); return flags[name] ?? null; },
    trackEvent(event, opts) { calls.push(['trackEvent', event, opts]); },
    trackExposureEvent(name, opts) { calls.push(['trackExposureEvent', name, opts]); },
    async flushEvents() { calls.push(['flushEvents']); },
    identity: 'user_1',
  };
}
