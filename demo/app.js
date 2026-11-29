// Checkout A/B test demo: shows the checkout button for the visitor's variant and records the conversion.
import flagsmith from '@flagsmith/flagsmith';
import { FLAGSMITH_ENVIRONMENT_KEY, FLAGSMITH_API_URL, FLAGSMITH_EVENTS_URL } from './config.js';

/** @param {string} id */
function el(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} is missing from the page`);
  return node;
}
const button = /** @type {HTMLButtonElement} */ (el('cta'));
const done = el('done');

// One stable ID per visitor: exposures and conversions are joined on it.
let userId = localStorage.getItem('demo_user_id');
if (!userId) { userId = crypto.randomUUID(); localStorage.setItem('demo_user_id', userId); }
el('uid').textContent = userId;

el('reset').onclick = async () => {
  await flagsmith.flushEvents();
  localStorage.removeItem('demo_user_id');
  location.reload();
};

await flagsmith.init({
  environmentID: FLAGSMITH_ENVIRONMENT_KEY,
  api: FLAGSMITH_API_URL,
  enableEvents: true,
  eventProcessorConfig: { eventsApiUrl: FLAGSMITH_EVENTS_URL },
});
await flagsmith.identify(userId);

// Exposure is recorded here, where the user actually sees the variation.
const flag = flagsmith.getExperimentFlag('checkout_button'); //Correct flag: checkout_button
const variant = flag?.value ?? 'control';
el('variant').textContent = variant;
button.textContent = variant === 'buy_now' ? 'Buy now' : 'Proceed to checkout'; //Correct variant name: buy_now
button.disabled = false;

// Conversion: the event name must match the metric exactly.
button.onclick = async () => {
  button.disabled = true;
  flagsmith.trackEvent('checkout_completed'); //Correct EventName: checkout_completed
  await flagsmith.flushEvents();
  done.textContent = 'Order placed. Thank you!';
};

// Send any buffered events before the page goes away.
addEventListener('pagehide', () => { flagsmith.flushEvents(); });
