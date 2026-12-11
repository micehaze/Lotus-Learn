import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCustomWord } from '../../server/services/collections.js';

test('a learner card may be empty or hold any script without an error', () => {
  assert.doesNotThrow(() => validateCustomWord({}, 'ta'));
  assert.doesNotThrow(() => validateCustomWord({ tamil: 'milk', english: 'milk' }, 'ta'));
  assert.doesNotThrow(() => validateCustomWord({ tamil: 'தமிழ்', english: '' }, 'ml'));
  const w = validateCustomWord({ tamil: '  ', english: 'x' }, 'ta');
  assert.equal(w.tamil, '');
  assert.equal(w.english, 'x');
});

test('card pictures are kept when small and dropped silently when too large or not an image', () => {
  const small = 'data:image/jpeg;base64,AAAA';
  assert.equal(validateCustomWord({ tamil: 'வீடு', english: 'house', frontImage: small, backImage: 'data:text/html,x' }, 'ta').frontImage, small);
  assert.equal(validateCustomWord({ tamil: 'வீடு', english: 'house', frontImage: small, backImage: 'data:text/html,x' }, 'ta').backImage, '');
  const huge = `data:image/jpeg;base64,${'A'.repeat(460_000)}`;
  assert.equal(validateCustomWord({ tamil: 'வீடு', english: 'house', frontImage: huge }, 'ta').frontImage, '');
});
