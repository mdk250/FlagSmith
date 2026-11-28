// Sam's three typos, plus correct code that must stay clean.
const flagsmith = globalThis.flagsmith;
const analytics = globalThis.analytics;

const typo = flagsmith.getExperimentFlag('checkout-button');                         // Sam 1
const flag = flagsmith.getExperimentFlag('checkout_button');
const label = flag?.value === 'buy-now' ? 'Buy now' : 'Proceed to checkout';         // Sam 3
flagsmith.trackEvent('checkoutCompleted');                                            // Sam 2

const variant = flag?.value ?? 'control';
if (variant === 'buy_now') flagsmith.trackEvent('checkout_completed');
analytics.trackEvent('page_view');
export { typo, label };
