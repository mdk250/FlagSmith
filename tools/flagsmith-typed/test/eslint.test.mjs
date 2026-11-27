import { test } from 'node:test';
import { RuleTester } from 'eslint';
import plugin from '../src/eslint-plugin.mjs';

RuleTester.describe = (name, fn) => fn();
RuleTester.it = (name, fn) => test(`literal-names: ${name}`, fn);
RuleTester.itOnly = RuleTester.it;

new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } }).run(
  'literal-names', plugin.rules['literal-names'], {
    valid: [
      "flagsmith.getExperimentFlag('checkout_button_copy')",
      "flagsmith.trackEvent('checkout_completed', { value: 1 })",
      'fs.trackExposureEvent(`checkout_button_copy`)',
      'other.track(name)', // not an experiment call
    ],
    invalid: [
      { code: 'flagsmith.getExperimentFlag(name)', errors: [{ messageId: 'literal' }] },
      { code: "flagsmith.trackEvent('checkout_' + step)", errors: [{ messageId: 'literal' }] },
      { code: 'flagsmith.trackExposureEvent(`flag_${id}`)', errors: [{ messageId: 'literal' }] },
      { code: 'flagsmith.trackEvent()', errors: [{ messageId: 'missing' }] },
    ],
  });
