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
