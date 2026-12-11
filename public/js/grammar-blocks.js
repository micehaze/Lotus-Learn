// Shows a grammar note's blocks to learners (and in the admin's preview), and makes the interactive windows
// work: tabs, reveal, quiz, fill in the blank, ordering and picture points. Everything a note holds is text
// or a link to its own pictures and audio, so nothing here runs content from the admin.
import { h, raw, ta, transliterate } from './core.js';
import { sanitizeRich } from '/shared/rich.js';
import { youtubeId } from '/shared/blocks.js';

const mediaUrl = (id) => `/api/grammar-media/${id}`;
const rich = (html) => raw(sanitizeRich(html));
let uid = 0;
const nextId = (p) => `${p}-${++uid}`;

const win = (color, title, body, extra = '') => h`<section class="gb-window gb-c-${color} ${extra}">${title ? h`<h3 class="gb-title">${title}</h3>` : ''}${body}</section>`;

function grid(rows, labelled) {
  const width = Math.max(1, ...rows.map((r) => r.length));
  return h`<div class="table-wrap"><table class="gb-table">${rows.map((r, i) => h`<tr>${Array.from({ length: width }, (_, k) => {
    const c = r[k] ?? '';
    if (i === 0) return h`<th scope="col">${c}</th>`;
    if (labelled && k === 0) return h`<th scope="row">${c}</th>`;
    return h`<td>${c}</td>`;
  })}</tr>`)}</table></div>`;
}

const example = (e, lang) => h`<div class="gb-pair">${ta(e.native, { lang, block: true })}<p class="gb-en">${e.en}</p>${e.note ? h`<p class="gb-note small muted">${e.note}</p>` : ''}</div>`;

/** One block, as a learner sees it. */
function one(b, lang) {
  const d = b.data;
  switch (b.type) {
    case 'text': return h`<div class="gb-text">${rich(d.html)}</div>`;
    case 'transliteration': return d.text ? h`<div class="gb-translit"><span class="ta" lang="${lang}">${d.text}</span><span class="tr">${d.roman || transliterate(d.text)}</span></div>` : '';
    case 'divider': return h`<hr class="gb-divider">`;
    case 'textPanel': return win(d.color, d.title, h`<div class="gb-text">${rich(d.html)}</div>`);
    case 'rule': return win(d.color, d.title || 'Rule', h`<div class="gb-text">${rich(d.html)}</div>`, 'gb-rule');
    case 'callout': return h`<aside class="gb-callout gb-tone-${d.tone}">${d.title ? h`<strong>${d.title}</strong>` : ''}<div class="gb-text">${rich(d.html)}</div></aside>`;
    case 'examplePair': return win(d.color, '', example(d, lang));
    case 'exampleList': return win(d.color, d.title, h`<ol class="gb-examples">${d.items.map((e) => h`<li>${example(e, lang)}</li>`)}</ol>`);
    case 'table': return win(d.color, d.title, grid(d.rows, false));
    case 'comparison': return win(d.color, d.title, grid(d.rows, true));
    case 'tabs': return h`<div class="gb-window gb-c-${d.color} gb-tabs" data-gb-tabs>${d.title ? h`<h3 class="gb-title">${d.title}</h3>` : ''}
      <div class="gb-tablist" role="tablist">${d.tabs.map((t, i) => h`<button type="button" role="tab" class="gb-tab" aria-selected="${i === 0 ? 'true' : 'false'}" data-gb="tab" data-i="${i}">${t.name}</button>`)}</div>
      ${d.tabs.map((t, i) => h`<div class="gb-panel" role="tabpanel" ${i ? raw('hidden') : ''}>${list(t.blocks, lang)}</div>`)}</div>`;
    case 'accordion': return h`<div class="gb-window gb-c-${d.color} gb-accordion">${d.title ? h`<h3 class="gb-title">${d.title}</h3>` : ''}
      ${d.sections.map((s, i) => h`<details class="gb-section" ${i === 0 ? raw('open') : ''}><summary>${s.name}</summary><div class="gb-panel">${list(s.blocks, lang)}</div></details>`)}</div>`;
    case 'image': return d.mediaId ? h`<figure class="gb-figure"><img src="${mediaUrl(d.mediaId)}" alt="${d.alt || d.caption || ''}" loading="lazy">${d.caption ? h`<figcaption>${d.caption}</figcaption>` : ''}</figure>` : '';
    case 'audio': return d.mediaId ? h`<figure class="gb-audio">${d.title ? h`<figcaption>${d.title}</figcaption>` : ''}<audio controls preload="none" src="${mediaUrl(d.mediaId)}"></audio>${d.transcript ? h`<details><summary>Transcript</summary><p class="gb-transcript">${d.transcript}</p></details>` : ''}</figure>` : '';
    case 'video': return d.videoId ? h`<figure class="gb-video"><iframe src="https://www.youtube-nocookie.com/embed/${d.videoId}" title="${d.title || 'YouTube video'}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>${d.caption ? h`<figcaption>${d.caption}</figcaption>` : ''}</figure>` : '';
    case 'reveal': return h`<div class="gb-window gb-c-${d.color} gb-reveal">${d.title ? h`<h3 class="gb-title">${d.title}</h3>` : ''}
      <button type="button" class="gb-reveal-front" aria-expanded="false" data-gb="reveal">${d.front}<span class="gb-hint">Tap to reveal</span></button>
      <div class="gb-back" hidden>${d.back}</div></div>`;
    case 'quiz': return h`<section class="gb-window gb-c-${d.color} gb-quiz" data-gb-quiz data-correct="${d.correct}">
      <h3 class="gb-title">${d.title}</h3><p class="gb-q">${d.question}</p>
      <div class="gb-options">${d.options.map((o, i) => h`<button type="button" class="gb-option" data-gb="quiz" data-i="${i}">${o}</button>`)}</div>
      <p class="gb-feedback" aria-live="polite"></p>${d.explanation ? h`<p class="gb-explain" hidden>${d.explanation}</p>` : ''}</section>`;
    case 'fillBlank': {
      const [before, ...after] = String(d.sentence).split('___');
      return h`<section class="gb-window gb-c-${d.color} gb-fill" data-gb-fill data-answer="${d.answer}">
        <h3 class="gb-title">${d.title}</h3>
        <p class="gb-sentence">${before}<input class="gb-gap" type="text" aria-label="Your answer" autocomplete="off" spellcheck="false">${after.join('___')}</p>
        ${d.hint ? h`<p class="small muted">Hint: ${d.hint}</p>` : ''}
        <div class="btn-row"><button type="button" class="btn btn--small" data-gb="fill">Check</button></div>
        <p class="gb-feedback" aria-live="polite"></p>${d.explanation ? h`<p class="gb-explain" hidden>${d.explanation}</p>` : ''}</section>`;
    }
    case 'ordering': return h`<section class="gb-window gb-c-${d.color} gb-order" data-gb-order>
      <h3 class="gb-title">${d.title}</h3>
      <ol class="gb-parts">${d.parts.map((p, i) => h`<li data-i="${i}"><span>${p}</span><span class="gb-move"><button type="button" class="btn btn--small btn--ghost" data-gb="up" aria-label="Move up">↑</button><button type="button" class="btn btn--small btn--ghost" data-gb="down" aria-label="Move down">↓</button></span></li>`)}</ol>
      <div class="btn-row"><button type="button" class="btn btn--small" data-gb="order-check">Check order</button></div>
      <p class="gb-feedback" aria-live="polite"></p></section>`;
    case 'hotspots': {
      if (!d.mediaId) return '';
      return win(d.color, d.title, h`<div class="gb-hot-wrap"><img src="${mediaUrl(d.mediaId)}" alt="${d.title || ''}" loading="lazy">${d.points.map((p, i) => h`<button type="button" class="gb-dot" style="left:${p.x}%;top:${p.y}%" data-gb="dot" data-label="${p.label}" aria-label="Point ${i + 1}">${i + 1}</button>`)}</div><p class="gb-feedback" aria-live="polite">Tap a number to read it.</p>`, 'gb-hot');
    }
    default: return '';
  }
}

function list(blocks, lang) {
  return (blocks || []).map((b) => one(b, lang));
}

/** The whole note, in order. Use with bindBlocks() once the HTML is in the page. */
export function renderBlocks(blocks, lang = 'ta') {
  return h`<div class="gb-note">${list(blocks, lang)}</div>`;
}

const norm = (s) => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

function shuffleParts(section) {
  const ol = section.querySelector('.gb-parts');
  if (!ol) return;
  const items = [...ol.children];
  if (items.length < 2) return;
  for (let tries = 0; tries < 10; tries += 1) {
    const copy = [...items].sort(() => Math.random() - 0.5);
    if (copy.some((el, i) => el !== items[i])) { copy.forEach((el) => ol.appendChild(el)); return; }
  }
}

const feedback = (root, text, ok) => {
  const el = root.querySelector('.gb-feedback');
  if (!el) return;
  el.textContent = text;
  el.dataset.ok = ok === undefined ? '' : ok ? 'yes' : 'no';
};

/** Makes the interactive windows inside `root` work. */
export function bindBlocks(root) {
  root.querySelectorAll('[data-gb-order]').forEach(shuffleParts);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gb]');
    if (!b || !root.contains(b)) return;
    const kind = b.dataset.gb;
    if (kind === 'tab') {
      const wrap = b.closest('[data-gb-tabs]');
      wrap.querySelectorAll('.gb-tab').forEach((t) => { t.setAttribute('aria-selected', t === b ? 'true' : 'false'); });
      [...wrap.querySelectorAll(':scope > .gb-panel')].forEach((p, i) => { p.hidden = i !== Number(b.dataset.i); });
    } else if (kind === 'reveal') {
      const back = b.nextElementSibling;
      const open = back.hidden;
      back.hidden = !open;
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    } else if (kind === 'quiz') {
      const sec = b.closest('[data-gb-quiz]');
      if (sec.dataset.done) return;
      sec.dataset.done = '1';
      const correct = Number(sec.dataset.correct);
      const picked = Number(b.dataset.i);
      sec.querySelectorAll('.gb-option').forEach((o, k) => {
        o.disabled = true;
        if (k === correct) o.classList.add('is-right');
        if (k === picked && picked !== correct) o.classList.add('is-wrong');
      });
      feedback(sec, picked === correct ? 'Correct!' : 'Not quite. The highlighted answer is right.', picked === correct);
      const ex = sec.querySelector('.gb-explain'); if (ex) ex.hidden = false;
    } else if (kind === 'fill') {
      const sec = b.closest('[data-gb-fill]');
      const input = sec.querySelector('.gb-gap');
      const ok = norm(input.value) === norm(sec.dataset.answer);
      input.classList.toggle('is-right', ok);
      input.classList.toggle('is-wrong', !ok);
      feedback(sec, ok ? 'Correct!' : `Not quite. The answer is “${sec.dataset.answer}”.`, ok);
      const ex = sec.querySelector('.gb-explain'); if (ex) ex.hidden = false;
    } else if (kind === 'up' || kind === 'down') {
      const li = b.closest('li');
      if (kind === 'up' && li.previousElementSibling) li.parentElement.insertBefore(li, li.previousElementSibling);
      if (kind === 'down' && li.nextElementSibling) li.parentElement.insertBefore(li.nextElementSibling, li);
    } else if (kind === 'order-check') {
      const sec = b.closest('[data-gb-order]');
      const seq = [...sec.querySelectorAll('.gb-parts > li')].map((li) => Number(li.dataset.i));
      const ok = seq.every((v, i) => v === i);
      feedback(sec, ok ? 'Correct order!' : 'Not yet. Try again.', ok);
    } else if (kind === 'dot') {
      const sec = b.closest('.gb-hot');
      sec.querySelectorAll('.gb-dot').forEach((d) => d.classList.toggle('is-on', d === b));
      feedback(sec, b.dataset.label);
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.gb-gap')) {
      e.preventDefault();
      e.target.closest('[data-gb-fill]').querySelector('[data-gb="fill"]').click();
    }
  });
}
