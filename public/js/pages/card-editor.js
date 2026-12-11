// Card editor for new collections. Used by Collections ("Create collection"), Vocabulary and Daily Topic ("Add").
// Each card has a front (word or phrase, with an optional picture) and a back (translation, with an optional picture).
// A click on an empty part of the card flips it. Ctrl+V pastes a picture onto the side being shown.
// "More" adds a card. "Save" creates the collection with every card that has something on it.
import { h, api, toast, modal, errorsBox } from '../core.js';

const MAX_PICTURE_CHARS = 450_000; // the server keeps pictures up to this size
const SIZES = [[900, 0.8], [700, 0.7], [500, 0.6]]; // longest side and JPEG quality, tried in order

const newCard = () => ({ front: '', back: '', frontImage: '', backImage: '', side: 'front' });
const hasContent = (c) => c.front.trim() || c.back.trim() || c.frontImage || c.backImage;

/** Scales a pasted picture down until it fits the server limit. Returns '' when it cannot. */
export async function shrinkPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const [max, quality] of SIZES) {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_PICTURE_CHARS) return data;
    }
    return '';
  } catch {
    return '';
  } finally {
    URL.revokeObjectURL(url);
  }
}

function picture(src, side) {
  if (src) return h`<div class="ce-pic"><img src="${src}" alt=""><button class="ce-x btn btn--small btn--ghost" type="button" data-remove="${side}" aria-label="Remove picture">×</button></div>`;
  return h`<div class="ce-drop">Paste a picture here (Ctrl+V)</div>`;
}

/** Mounts the editor into `root`. `onSaved(collectionId)` runs after the collection is created. */
export function mountCardEditor(root, { onSaved } = {}) {
  const cards = [newCard()];
  let current = 0;
  let title = '';
  let saving = false;

  function render() {
    const c = cards[current];
    root.innerHTML = String(h`<div class="ce">
      <div class="ce-top">
        <label class="field" style="flex:1"><span>Collection name</span><input name="title" maxlength="80" placeholder="Romantic vocabulary" value="${title}"></label>
        <span class="small muted">Card ${current + 1} of ${cards.length}</span>
      </div>
      <div class="btn-row"><button class="btn btn--ghost btn--small" type="button" data-prev ${current ? '' : 'disabled'}>‹ Previous</button><button class="btn btn--ghost btn--small" type="button" data-next ${current < cards.length - 1 ? '' : 'disabled'}>Next ›</button></div>
      <div class="ce-card ${c.side === 'back' ? 'is-back' : ''}" data-card>
        <div class="ce-face ce-front">
          <span class="ce-label">Word or phrase</span>
          <textarea data-field="front" placeholder="Write a word or a phrase">${c.front}</textarea>
          ${picture(c.frontImage, 'front')}
        </div>
        <div class="ce-face ce-back">
          <span class="ce-label">Translation</span>
          <textarea data-field="back" placeholder="Write the translation or meaning">${c.back}</textarea>
          ${picture(c.backImage, 'back')}
        </div>
      </div>
      <p class="small muted">Click an empty part of the card to turn it over.</p>
      <div data-err></div>
      <div class="btn-row"><button class="btn btn--bloom" type="button" data-save ${saving ? 'disabled' : ''}>Save</button><button class="btn btn--cyan" type="button" data-more>More</button></div>
    </div>`);
    bind();
  }

  function bind() {
    const card = root.querySelector('[data-card]');
    root.querySelector('[name=title]').addEventListener('input', (e) => { title = e.target.value; });
    root.querySelectorAll('textarea[data-field]').forEach((ta) => ta.addEventListener('input', () => { cards[current][ta.dataset.field] = ta.value; }));
    card.addEventListener('click', (e) => {
      if (e.target.closest('textarea, button, img')) return;
      cards[current].side = cards[current].side === 'front' ? 'back' : 'front';
      render();
    });
    card.addEventListener('paste', async (e) => {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (!item) return; // plain text paste goes into the textarea as usual
      e.preventDefault();
      const side = cards[current].side;
      const data = await shrinkPicture(item.getAsFile());
      if (!data) return;
      cards[current][side === 'front' ? 'frontImage' : 'backImage'] = data;
      render();
    });
    root.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
      cards[current][b.dataset.remove === 'front' ? 'frontImage' : 'backImage'] = '';
      render();
    }));
    root.querySelector('[data-prev]')?.addEventListener('click', () => { current -= 1; render(); });
    root.querySelector('[data-next]')?.addEventListener('click', () => { current += 1; render(); });
    root.querySelector('[data-more]').addEventListener('click', () => { cards.push(newCard()); current = cards.length - 1; render(); });
    root.querySelector('[data-save]').addEventListener('click', save);
  }

  async function save() {
    const filled = cards.filter(hasContent);
    if (!filled.length) { root.querySelector('[data-err]').innerHTML = '<p class="small muted">Write something on at least one card.</p>'; return; }
    saving = true;
    root.querySelector('[data-save]').disabled = true;
    try {
      const col = await api('/collections', { method: 'POST', body: { title: title.trim() || 'New collection' } });
      for (const c of filled) {
        await api(`/collections/${col.id}/words`, { method: 'POST', body: { tamil: c.front.trim(), english: c.back.trim(), frontImage: c.frontImage, backImage: c.backImage } })
          .catch((err) => { if (err.status !== 409) throw err; }); // a card that is already in the collection is skipped
      }
      toast('Collection saved.');
      onSaved?.(col.id);
    } catch (err) {
      saving = false;
      root.querySelector('[data-err]').innerHTML = String(errorsBox(err));
      root.querySelector('[data-save]').disabled = false;
    }
  }

  render();
}

/** The same editor in a large window, for Vocabulary and Daily Topic. */
export function openCardEditor({ navigate }) {
  modal({
    title: 'New collection', variant: 'salmon', wide: true,
    body: h`<div data-card-editor></div>`,
    onMount(el, close) {
      mountCardEditor(el.querySelector('[data-card-editor]'), {
        onSaved: (id) => { close(); navigate(`/collections/${id}`); },
      });
    },
  });
}
