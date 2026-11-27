// ESLint plugin: flagsmith-typed/literal-names
// Requires a string literal as the name argument of experiment calls, because the type check
// (and the generated list of valid names) can only verify names that are written out in the code.
const CHECKED = new Set(['getExperimentFlag', 'trackExposureEvent', 'trackEvent']);

const isLiteralName = (node) =>
  (node.type === 'Literal' && typeof node.value === 'string') ||
  (node.type === 'TemplateLiteral' && node.expressions.length === 0);

const literalNames = {
  meta: {
    type: 'problem',
    docs: { description: 'Require literal flag and event names in Flagsmith experiment calls' },
    schema: [],
    messages: {
      literal: "{{method}}() needs a literal name (e.g. {{method}}('checkout_button_copy')) so it can be checked against Flagsmith. A name built at runtime is not type-checked.",
      missing: '{{method}}() is called without a name.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        const method = callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier'
          ? callee.property.name : null;
        if (!method || !CHECKED.has(method)) return;
        const [first] = node.arguments;
        if (!first) context.report({ node, messageId: 'missing', data: { method } });
        else if (!isLiteralName(first)) context.report({ node: first, messageId: 'literal', data: { method } });
      },
    };
  },
};

const plugin = { meta: { name: 'flagsmith-typed', version: '0.1.0' }, rules: { 'literal-names': literalNames } };
export default plugin;
