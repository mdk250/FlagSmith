// Finds Flagsmith flag, variant and event names in JS/TS source that don't exist in Flagsmith.
// Pure: (source text, model of valid names) -> findings. No VS Code dependency, so it is unit tested.
//
// model: the same shape the flagsmith-typed generator builds (tools/flagsmith-typed/src/model.mjs):
//   { environments: [{ key, name }], flags: { [name]: { kind: 'literal', values } | { kind: 'widened' } },
//     experimentFlags: [name], events: [name] }
//
// finding: { start, end, code, message, replacement }   (start/end: offsets of the literal, quotes included;
//          replacement: the corrected literal for a quick fix, or null)
import ts from 'typescript';
import { suggest } from '../../flagsmith-typed/src/suggest.mjs';

/** Receivers whose trackEvent/getValue/hasFeature calls are checked (case-insensitive regex). */
export const DEFAULT_CLIENT_PATTERN = 'flagsmith|^fs$|^sdk$';

const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
]);
const NEGATED = new Set([ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
const FALLBACK = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken]);
const AMBIGUOUS = Symbol('ambiguous');

function scriptKind(fileName = '') {
  const ext = /\.([a-z]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') return ts.ScriptKind.TS;
  if (ext === 'tsx') return ts.ScriptKind.TSX;
  if (ext === 'jsx') return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

/** Strips wrappers that don't change the value: (x), x as T, x!, <T>x, x satisfies T, await x. */
function unwrap(e) {
  while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)
    || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e) || ts.isAwaitExpression(e))) e = e.expression;
  return e;
}

/** A literal the code compares against: string, number, true/false. */
function literalOf(e) {
  e = unwrap(e);
  if (!e) return null;
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { value: e.text, node: e };
  if (ts.isNumericLiteral(e)) return { value: Number(e.text), node: e };
  if (e.kind === ts.SyntaxKind.TrueKeyword) return { value: true, node: e };
  if (e.kind === ts.SyntaxKind.FalseKeyword) return { value: false, node: e };
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand)) {
    return { value: -Number(e.operand.text), node: e };
  }
  return null;
}

/** x.method(...) or x?.method(...) -> { method, receiver, args }. */
function methodCall(node) {
  if (!ts.isCallExpression(node)) return null;
  const callee = unwrap(node.expression);
  if (!ts.isPropertyAccessExpression(callee)) return null;
  return { method: callee.name.text, receiver: callee.expression, args: node.arguments };
}

/** The name a receiver is known by: flagsmith, this.flagsmith -> 'flagsmith'. */
function receiverName(e) {
  e = unwrap(e);
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return null;
}

/**
 * What an expression holds, as far as experiments are concerned:
 *   { kind: 'flag', flag }   the object returned by getExperimentFlag('flag')
 *   { kind: 'value', flag }  that flag's value (flag.value, flag?.value ?? 'control', or a variable holding it)
 */
function classify(e, bindings) {
  e = unwrap(e);
  if (!e) return null;
  const call = methodCall(e);
  if (call?.method === 'getExperimentFlag') {
    const lit = literalOf(call.args[0]);
    return typeof lit?.value === 'string' ? { kind: 'flag', flag: lit.value } : null;
  }
  if (ts.isPropertyAccessExpression(e) && e.name.text === 'value') {
    const inner = classify(e.expression, bindings);
    return inner?.kind === 'flag' ? { kind: 'value', flag: inner.flag } : null;
  }
  if (ts.isIdentifier(e)) {
    const b = bindings.get(e.text);
    return b && b !== AMBIGUOUS ? b : null;
  }
  if (ts.isBinaryExpression(e) && FALLBACK.has(e.operatorToken.kind)) {
    const left = classify(e.left, bindings);
    return left?.kind === 'value' ? left : null;
  }
  return null;
}

/**
 * Pass 1: variables that hold an experiment flag or its value, in source order (so chains like
 * `const flag = ...; const variant = flag?.value` resolve). Scopes are not tracked: a name that is
 * declared more than once with a different meaning (or used as a parameter) is ignored to avoid
 * false errors.
 */
function collectBindings(sf) {
  const bindings = new Map();
  const record = (name, c) => {
    const prev = bindings.get(name);
    if (prev === undefined) bindings.set(name, c);
    else if (prev === AMBIGUOUS || !c || !prev || prev.kind !== c.kind || prev.flag !== c.flag) bindings.set(name, AMBIGUOUS);
  };
  const visit = (node) => {
    if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name)) {
        record(node.name.text, classify(node.initializer, bindings));
      } else if (ts.isObjectBindingPattern(node.name)) {
        const source = classify(node.initializer, bindings);
        for (const el of node.name.elements) {
          if (!ts.isIdentifier(el.name)) continue;
          const prop = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : el.name.text;
          record(el.name.text, source?.kind === 'flag' && prop === 'value' ? { kind: 'value', flag: source.flag } : null);
        }
      }
    } else if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      record(node.name.text, null);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return bindings;
}

function quoted(node, text, value) {
  if (typeof value !== 'string') return JSON.stringify(value);
  const q = text[node.getStart()];
  if (q !== '"' && q !== "'" && q !== '`') return JSON.stringify(value);
  return q + value.replace(/\\/g, '\\\\').split(q).join(`\\${q}`) + q;
}

const show = (v) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));

export function analyze(text, fileName, model, { clientPattern = DEFAULT_CLIENT_PATTERN } = {}) {
  const sf = ts.createSourceFile(fileName || 'file.js', text, ts.ScriptTarget.Latest, true, scriptKind(fileName));
  const bindings = collectBindings(sf);
  let client;
  try { client = new RegExp(clientPattern, 'i'); } catch { client = new RegExp(DEFAULT_CLIENT_PATTERN, 'i'); }
  const isClient = (receiver) => { const n = receiverName(receiver); return n != null && client.test(n); };

  const names = model.environments.map((e) => `"${e.name}"`);
  const where = names.length === 1 ? `environment ${names[0]}` : `environments ${names.join(', ')}`;
  const findings = [];
  const report = (node, code, message, fix) => {
    const hint = fix != null ? ` Did you mean ${show(fix)}?` : '';
    findings.push({
      start: node.getStart(), end: node.getEnd(), code, message: message + hint,
      replacement: fix != null ? quoted(node, text, fix) : null,
    });
  };

  function checkExperimentFlag(lit) {
    const name = lit.value;
    if (model.experimentFlags.includes(name)) return;
    const fix = suggest(name, model.experimentFlags);
    if (name in model.flags) {
      report(lit.node, 'no-experiment', `'${name}' has no active experiment in ${where}, so no exposure is recorded.`, fix);
    } else {
      report(lit.node, 'unknown-flag', `'${name}' is not a flag in this Flagsmith project, so this always returns null.`, fix);
    }
  }

  function checkFlag(lit) {
    const all = Object.keys(model.flags);
    if (all.includes(lit.value)) return;
    report(lit.node, 'unknown-flag', `'${lit.value}' is not a flag in this Flagsmith project.`, suggest(lit.value, all));
  }

  function checkEvent(lit) {
    if (model.events.includes(lit.value)) return;
    report(lit.node, 'unknown-event',
      `Event '${lit.value}' matches no experiment metric in ${where}, so these conversions are not counted.`,
      suggest(lit.value, model.events));
  }

  function checkVariant(flag, lit, context) {
    if (!model.experimentFlags.includes(flag)) return; // the flag name itself is already reported
    const def = model.flags[flag];
    if (def?.kind !== 'literal' || def.values.some((v) => v === lit.value)) return;
    const values = def.values.map(show).join(', ');
    const effect = {
      equal: 'so this comparison is never true',
      notEqual: 'so this comparison is always true',
      case: 'so this case never runs',
      fallback: 'so this fallback is a value Flagsmith never sends',
    }[context];
    const strings = def.values.filter((v) => typeof v === 'string');
    const fix = typeof lit.value === 'string' ? suggest(lit.value, strings) : null;
    report(lit.node, 'unknown-variant', `${show(lit.value)} is not a variant of '${flag}' (${values}), ${effect}.`, fix);
  }

  const visit = (node) => {
    const call = methodCall(node);
    if (call) {
      const lit = literalOf(call.args[0]);
      if (typeof lit?.value === 'string') {
        if (call.method === 'getExperimentFlag' || call.method === 'trackExposureEvent') checkExperimentFlag(lit);
        else if (call.method === 'trackEvent' && isClient(call.receiver)) checkEvent(lit);
        else if ((call.method === 'getValue' || call.method === 'hasFeature') && isClient(call.receiver)) checkFlag(lit);
      }
    } else if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (EQUALITY.has(op)) {
        for (const [side, other] of [[node.left, node.right], [node.right, node.left]]) {
          const c = classify(side, bindings);
          const lit = c?.kind === 'value' && literalOf(other);
          if (lit) { checkVariant(c.flag, lit, NEGATED.has(op) ? 'notEqual' : 'equal'); break; }
        }
      } else if (FALLBACK.has(op)) {
        const c = classify(node.left, bindings);
        const lit = c?.kind === 'value' && literalOf(node.right);
        if (lit) checkVariant(c.flag, lit, 'fallback');
      }
    } else if (ts.isSwitchStatement(node)) {
      const c = classify(node.expression, bindings);
      if (c?.kind === 'value') {
        for (const clause of node.caseBlock.clauses) {
          const lit = ts.isCaseClause(clause) && literalOf(clause.expression);
          if (lit) checkVariant(c.flag, lit, 'case');
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings.sort((a, b) => a.start - b.start);
}
