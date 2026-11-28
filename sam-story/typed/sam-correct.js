// @ts-check
// Scenario 4: the correct code. Expect no errors.
import { flagsmith } from './flagsmith.gen.js';

const flag = flagsmith.getExperimentFlag('checkout_button');
const label = flag?.value === 'buy_now' ? 'Buy now' : 'Proceed to checkout';
flagsmith.trackEvent('checkout_completed');
