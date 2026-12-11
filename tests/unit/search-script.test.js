import test from 'node:test';
import assert from 'node:assert/strict';
import { hasForeignScript } from '../../server/services/vocabulary.js';

test('Malayalam dictionary rejects Telugu-script words and keeps Malayalam ones', () => {
  assert.equal(hasForeignScript('అమ్మ', 'ml'), true);
  assert.equal(hasForeignScript('അമ്മ', 'ml'), false);
  assert.equal(hasForeignScript('mother', 'ml'), false);
});

test('Tamil dictionary rejects Kannada-script words', () => {
  assert.equal(hasForeignScript('ಅಮ್ಮ', 'ta'), true);
  assert.equal(hasForeignScript('அம்மா', 'ta'), false);
});
