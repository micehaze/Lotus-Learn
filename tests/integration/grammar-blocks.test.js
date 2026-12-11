import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, registerUser } from '../helpers.js';

let srv;
before(async () => { srv = await startTestServer(); });
after(async () => { await srv.close(); });

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function admin() {
  const c = srv.client();
  const u = await registerUser(c);
  srv.app.db.run("UPDATE users SET role = 'admin' WHERE email = ?", u.email);
  return c;
}
const textBlock = (html) => ({ id: 'b1', type: 'text', data: { html } });

test('a draft with unfinished windows is kept, and learners never see it', async () => {
  const a = await admin();
  const created = await a.post('/api/admin/grammar', { title: 'Unpublished zq17 draft', blocks: [textBlock('<p>Draft text</p>')], status: 'draft' });
  assert.equal(created.status, 200);
  const learner = srv.client(); await registerUser(learner);
  const list = await learner.get('/api/grammar?status=draft');
  assert.ok(!JSON.stringify(list.data).includes('zq17'), 'status=draft query cannot leak drafts');
  assert.equal((await learner.get(`/api/grammar/${created.data.id}`)).status, 404);
});

test('posting an incomplete note is refused with the list of problems', async () => {
  const a = await admin();
  const quiz = { id: 'q1', type: 'quiz', data: { question: '', options: ['', ''], correct: 0 } };
  const created = await a.post('/api/admin/grammar', { title: 'Incomplete', blocks: [quiz], status: 'draft' });
  const posted = await a.post(`/api/admin/grammar/${created.data.id}/status`, { status: 'published' });
  assert.equal(posted.status, 400);
  assert.ok(Array.isArray(posted.data.details?.problems) && posted.data.details.problems.length > 0);
});

test('a picture uploads once, is served to signed-in users only, and is refused when unsafe', async () => {
  const a = await admin();
  const up = await a.post('/api/admin/grammar-media', { dataUrl: PNG });
  assert.equal(up.status, 200);
  assert.ok(up.data.id);

  const learner = srv.client(); await registerUser(learner);
  const pic = await learner.get(`/api/grammar-media/${up.data.id}`);
  assert.equal(pic.status, 200);

  const anon = srv.client();
  assert.ok((await anon.get(`/api/grammar-media/${up.data.id}`)).status >= 401, 'anonymous users cannot fetch pictures');

  assert.ok((await a.post('/api/admin/grammar-media', { dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' })).status >= 400, 'only picture and audio types are accepted');
  const huge = 'data:image/png;base64,' + 'A'.repeat(460 * 1024 * 4 / 3);
  assert.ok((await a.post('/api/admin/grammar-media', { dataUrl: huge })).status >= 400, 'files over the limit are refused');
});

test('templates can be saved, listed and deleted', async () => {
  const a = await admin();
  const saved = await a.post('/api/admin/grammar-templates', { name: 'Yes/no quiz', block: { id: 'q9', type: 'quiz', data: { question: 'Is it?', options: ['Yes', 'No'], correct: 0, explanation: '', title: '', color: 'salmon' } } });
  assert.equal(saved.status, 200);
  const list = await a.get('/api/admin/grammar-templates');
  assert.ok(list.data.items.some((t) => t.name === 'Yes/no quiz'));
  assert.equal((await a.del(`/api/admin/grammar-templates/${saved.data.id}`)).status, 200);
  const after2 = await a.get('/api/admin/grammar-templates');
  assert.ok(!after2.data.items.some((t) => t.name === 'Yes/no quiz'));
});
