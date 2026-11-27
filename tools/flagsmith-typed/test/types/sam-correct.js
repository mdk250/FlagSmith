// @ts-check
// Sam 4: the correct code. Must type-check with no errors.
import { flagsmith, manifest, withExperimentGuards } from './flagsmith.gen.js';

const fs = withExperimentGuards(flagsmith, manifest);
const flag = fs.getExperimentFlag('checkout_button_copy');
/** @type {'Buy now' | 'Proceed to checkout'} */
const label = flag?.value === 'buy_now' ? 'Buy now' : 'Proceed to checkout';
const enrolled = flag?.experiment?.inExperiment;
fs.trackEvent('checkout_completed', { value: 129 });
await fs.flushEvents();
export { label, enrolled };
