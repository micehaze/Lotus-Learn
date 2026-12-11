import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRich, textToRich, richToText } from '../../shared/rich.js';
import { normalizeBlocks, newBlock, youtubeId, collectMediaIds, legacyToBlocks, blockPlainText } from '../../shared/blocks.js';

test('sanitizeRich keeps allowed tags and removes scripts, handlers and images', () => {
  const out = sanitizeRich('<p>Hi <b>there</b></p><script>alert(1)</script><img src=x onerror=alert(1)><span onclick="x()" class="c-green">ok</span>');
  assert.ok(out.includes('<b>there</b>'));
  assert.ok(out.includes('class="c-green"'));
  assert.ok(!/script|onerror|onclick|<img/i.test(out), out);
});

test('sanitizeRich only allows colour classes on span and mark', () => {
  const out = sanitizeRich('<span class="evil">a</span><mark class="hl-cyan">b</mark>');
  assert.ok(!out.includes('evil'));
  assert.ok(out.includes('hl-cyan'));
});

test('textToRich and richToText round-trip plain paragraphs', () => {
  const rich = textToRich('First line\nstill first\n\nSecond');
  assert.ok(rich.includes('<br>'));
  assert.ok(rich.includes('<p>'));
  assert.equal(richToText(rich).trim().split('\n').filter(Boolean).length >= 2, true);
});

test('youtubeId accepts an ID and common URL shapes, and rejects other input', () => {
  assert.equal(youtubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://example.com/video'), '');
  assert.equal(youtubeId(''), '');
});

test('a complete note with several windows has no problems', () => {
  const quiz = newBlock('quiz');
  quiz.data.question = 'Which is correct?';
  quiz.data.options = ['A', 'B'];
  quiz.data.correct = 1;
  const text = newBlock('text');
  text.data.html = '<p>Hello</p>';
  const { problems, blocks } = normalizeBlocks([text, quiz], { lang: 'ta' });
  assert.deepEqual(problems, []);
  assert.equal(blocks.length, 2);
});

test('incomplete windows are reported as problems, not thrown', () => {
  const quiz = newBlock('quiz');
  const { problems } = normalizeBlocks([quiz], { lang: 'ta' });
  assert.ok(problems.some((p) => /question/i.test(p)), problems.join(' | '));
});

test('containers cannot hold other containers', () => {
  const inner = newBlock('accordion');
  const outer = newBlock('tabs');
  outer.data.tabs = [{ name: 'One', blocks: [inner] }];
  assert.throws(() => normalizeBlocks([outer], { lang: 'ta' }), /container|inside|nest/i);
});

test('an unknown block type is rejected', () => {
  assert.throws(() => normalizeBlocks([{ id: 'x', type: 'hologram', data: {} }], { lang: 'ta' }), /unknown|type/i);
});

test('collectMediaIds finds pictures inside tabs and sections', () => {
  const img = newBlock('image');
  img.data.mediaId = 7;
  const tabs = newBlock('tabs');
  tabs.data.tabs = [{ name: 'T', blocks: [img] }];
  const ids = [...collectMediaIds([tabs])];
  assert.deepEqual(ids, [7]);
});

test('legacy rule and examples become blocks', () => {
  const blocks = legacyToBlocks({
    rule: 'Use the dative for the receiver.',
    examples: [{ ta: 'அவனுக்கு', en: 'to him' }],
  });
  assert.ok(blocks.length >= 2);
  assert.ok(blockPlainText(blocks).includes('dative'));
});
