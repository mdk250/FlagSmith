import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggest, canonical } from '../src/suggest.mjs';

test('the three Sam typos get the right suggestion', () => {
  assert.equal(suggest('checkout-button', ['checkout_button']), 'checkout_button');
  assert.equal(suggest('checkoutCompleted', ['checkout_completed']), 'checkout_completed');
  assert.equal(suggest('buy-now', ['control', 'buy_now']), 'buy_now');
});

test('small misspellings are suggested, unrelated names are not', () => {
  assert.equal(suggest('checkout_buton', ['checkout_button']), 'checkout_button');
  assert.equal(suggest('checkout_buttons', ['checkout_button']), 'checkout_button');
  assert.equal(suggest('signup_completed', ['checkout_completed']), null);
  assert.equal(suggest('x', []), null);
});

test('an exact match needs no suggestion', () => {
  assert.equal(suggest('checkout_completed', ['checkout_completed']), null);
});

test('canonical form ignores case and separators', () => {
  assert.equal(canonical('Checkout-Completed'), canonical('checkout_completed'));
});
