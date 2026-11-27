// Builds a plain, deterministic model of what code may reference, per environment.
//
// model = {
//   environments: [{ key, name }],
//   flags: { [name]: { kind: 'literal', values: [...] } | { kind: 'widened', type: 'string' | ... } },
//   experimentFlags: [name, ...],   // flags with an active experiment in EVERY listed environment
//   events: [name, ...],            // metric event names present in EVERY listed environment
// }
const ACTIVE = new Set(['created', 'running', 'paused']);

function mvValue(o) {
  if (o.type === 'int') return o.integer_value;
  if (o.type === 'bool') return o.boolean_value;
  return o.string_value;
}
const typeOf = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'string');

/** Fetches one environment's raw data. Kept separate so tests can feed recorded responses. */
export async function fetchEnvironment(client, envKey) {
  const environment = await client.get(`api/v1/environments/${envKey}/`);
  const [features, metrics, experimentList] = await Promise.all([
    client.getAll(`api/v1/projects/${environment.project}/features/?page_size=100`),
    client.getAll(`api/v1/environments/${envKey}/experiment-metrics/`),
    client.getAll(`api/v1/environments/${envKey}/experiments/`),
  ]);
  // The list omits experiment_rollout (the control value); fetch details for active experiments.
  const experiments = await Promise.all(experimentList.filter((x) => ACTIVE.has(x.status))
    .map((x) => client.get(`api/v1/environments/${envKey}/experiments/${x.id}/`)));
  return { environment: { key: envKey, name: environment.name, project: environment.project }, features, metrics, experiments };
}

/** Pure: raw data for one environment -> model for that environment. */
export function buildEnvironmentModel(raw) {
  const flags = {};
  const experimentFlags = new Set();
  const byFeatureId = new Map();
  for (const x of raw.experiments) {
    if (!ACTIVE.has(x.status)) continue;
    const id = x.feature?.id ?? x.feature;
    byFeatureId.set(id, x);
  }
  for (const f of raw.features) {
    if (f.is_archived) continue;
    const exp = byFeatureId.get(f.id);
    if (exp) {
      // Experiment flag: the value is exactly control (the rollout's value) or one of the variants.
      const control = exp.experiment_rollout?.feature_state_value?.value ?? f.initial_value;
      const variants = (exp.feature?.multivariate_options ?? f.multivariate_options ?? []).map(mvValue);
      flags[f.name] = { kind: 'literal', values: [control, ...variants] };
      experimentFlags.add(f.name);
    } else {
      // Not in an experiment here: its value can be edited per environment, so only the type is known.
      flags[f.name] = { kind: 'widened', type: typeOf(f.initial_value) };
    }
  }
  const events = new Set(raw.metrics.map((m) => m.definition?.event).filter((e) => typeof e === 'string' && e));
  return {
    environments: [{ key: raw.environment.key, name: raw.environment.name }],
    flags, experimentFlags: [...experimentFlags], events: [...events],
  };
}

/**
 * Pure: combines several environments so generated code is valid in ALL of them.
 * Experiment flags and events are intersected; a flag's literal values are unioned
 * (a comparison is valid if the value can occur in any environment).
 */
export function mergeModels(models) {
  if (models.length === 0) throw new Error('No environments given.');
  const inAll = (lists) => lists.reduce((acc, l) => acc.filter((x) => l.includes(x)));
  const experimentFlags = inAll(models.map((m) => m.experimentFlags));
  const events = inAll(models.map((m) => m.events));
  const names = inAll(models.map((m) => Object.keys(m.flags)));
  const flags = {};
  for (const name of names) {
    const defs = models.map((m) => m.flags[name]);
    if (experimentFlags.includes(name)) {
      flags[name] = { kind: 'literal', values: defs.flatMap((d) => (d.kind === 'literal' ? d.values : [])) };
    } else {
      const types = new Set(defs.map((d) => (d.kind === 'widened' ? d.type : typeOf(d.values[0]))));
      flags[name] = { kind: 'widened', type: types.size === 1 ? [...types][0] : 'mixed' };
    }
  }
  return { environments: models.flatMap((m) => m.environments), flags, experimentFlags, events };
}

/** Pure: sorts and de-duplicates so output is byte-for-byte stable. */
export function normalize(model) {
  const sortVals = (vs) => [...new Map(vs.map((v) => [JSON.stringify(v), v])).values()]
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const flags = {};
  for (const name of Object.keys(model.flags).sort()) {
    const d = model.flags[name];
    flags[name] = d.kind === 'literal' ? { kind: 'literal', values: sortVals(d.values) } : { ...d };
  }
  return {
    environments: [...model.environments].sort((a, b) => a.name.localeCompare(b.name)),
    flags,
    experimentFlags: [...new Set(model.experimentFlags)].sort(),
    events: [...new Set(model.events)].sort(),
  };
}

/** Lists what is missing per environment, for the multi-environment report. */
export function diffEnvironments(models) {
  const merged = mergeModels(models);
  const report = [];
  for (const m of models) {
    const env = m.environments[0].name;
    for (const other of models) {
      if (other === m) continue;
      for (const f of other.experimentFlags) {
        if (!m.experimentFlags.includes(f)) report.push(`experiment flag '${f}' has no active experiment in "${env}"`);
      }
      for (const e of other.events) {
        if (!m.events.includes(e)) report.push(`event '${e}' has no metric in "${env}"`);
      }
    }
  }
  return { merged, missing: [...new Set(report)].sort() };
}
