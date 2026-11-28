// @ts-check
// Sam 1: flag name typo. Type-checked by tsc AND executed by run.mjs with the guards on.
/** @param {import('./flagsmith.gen.js').TypedFlagsmith} fs */
export function samCode(fs) {
  const flag = fs.getExperimentFlag('checkout-button');
  const label = flag?.value === 'buy_now' ? 'Buy now' : 'Proceed to checkout';
  fs.trackEvent('checkout_completed');
  return label;
}
