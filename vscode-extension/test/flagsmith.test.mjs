import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeApiUrl, explainError } from '../src/flagsmith.mjs';

test('normalizeApiUrl accepts what people paste', () => {
  assert.equal(normalizeApiUrl(''), 'https://api.flagsmith.com');
  assert.equal(normalizeApiUrl('https://api.flagsmith.com/'), 'https://api.flagsmith.com');
  assert.equal(normalizeApiUrl('http://localhost:8000/api/v1/'), 'http://localhost:8000');
  assert.equal(normalizeApiUrl('localhost:8000'), 'http://localhost:8000');
  assert.equal(normalizeApiUrl('flags.example.com/flagsmith/api'), 'https://flags.example.com/flagsmith');
  assert.throws(() => normalizeApiUrl('http://'));
});

test('explainError turns HTTP errors into actions', () => {
  assert.match(explainError(new Error('GET x -> HTTP 401: {}'), 'http://h'), /rejected the API key/);
  assert.match(explainError(new Error('GET http://h/api/v1/environments/abc/ -> HTTP 404: {}'), 'http://h'), /Flagsmith: Connect/);
  assert.equal(explainError(new Error('boom'), 'http://h'), 'boom');
});
