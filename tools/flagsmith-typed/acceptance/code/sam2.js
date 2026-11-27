// @ts-check
// Sam 2: event name typo. Type-checked by tsc AND executed by run.mjs with the guards on.
/** @param {import('./flagsmith.gen.js').TypedFlagsmith} fs */
export function samCode(fs) {
  const flag = fs.getExperimentFlag('checkout_button_copy');
  const label = flag?.value === 'buy_now' ? 'Buy now' : 'Proceed to checkout';
  fs.trackEvent('checkoutCompleted');
  return label;
}
