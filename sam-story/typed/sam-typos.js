// @ts-check
// Sam's code from scenarios 1-3, checked against the generated types. Expect 3 errors.
import { flagsmith } from './flagsmith.gen.js';

// Scenario 1: flag name typo (hyphen instead of underscore)
const flag1 = flagsmith.getExperimentFlag('checkout-button');
const label1 = flag1?.value === 'buy_now' ? 'Buy now' : 'Proceed to checkout';

// Scenario 2: event name typo (camelCase)
flagsmith.trackEvent('checkoutCompleted');

// Scenario 3: variant value typo (hyphen)
const flag3 = flagsmith.getExperimentFlag('checkout_button');
const label3 = flag3?.value === 'buy-now' ? 'Buy now' : 'Proceed to checkout';
