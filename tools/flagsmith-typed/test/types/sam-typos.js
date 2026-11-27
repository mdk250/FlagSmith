// @ts-check
// Sam's three typos. Each line below MUST be a type error: if one is not caught,
// the unused @ts-expect-error itself fails the type check.
import { flagsmith } from './flagsmith.gen.js';

// Sam 1: flag name typo (a real flag, but without an experiment in this environment)
// @ts-expect-error
flagsmith.getExperimentFlag('checkout_button');

// Sam 2: event name typo
// @ts-expect-error
flagsmith.trackEvent('checkoutCompleted');

// Sam 3: variant value typo
const flag = flagsmith.getExperimentFlag('checkout_button_copy');
// @ts-expect-error
if (flag?.value === 'buy-now') { /* never true */ }
