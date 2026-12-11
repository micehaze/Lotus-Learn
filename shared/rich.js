// Rich text for grammar notes. Only a small, fixed set of tags survives; any other tag is dropped and its text
// kept. The same rules run on the server (when a note is saved) and in the browser (when it is shown), so a
// note can never inject markup or script.

export const RICH_TAGS = ['b', 'strong', 'i', 'em', 'u', 'mark', 'span', 'br', 'p', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote'];
export const COLORS = ['salmon', 'green', 'cyan', 'bloom', 'coral', 'orange'];

const escapeText = (s) => s
  .replace(/&(?!(amp|lt|gt|quot|#39|nbsp|#\d+|#x[0-9a-f]+);)/gi, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/** Keeps only allowed tags. Spans and marks may carry a colour class (c-<colour> or hl-<colour>). */
export function sanitizeRich(input) {
  const src = String(input ?? '');
  const out = [];
  const stack = [];
  for (const part of src.split(/(<[^<>]*>)/)) {
    if (!part) continue;
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>$/.exec(part);
    if (!m) { out.push(escapeText(part)); continue; }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (!RICH_TAGS.includes(tag)) continue;
    if (tag === 'br') { out.push('<br>'); continue; }
    if (closing) {
      const at = stack.lastIndexOf(tag);
      if (at < 0) continue;
      while (stack.length > at) out.push(`</${stack.pop()}>`);
      continue;
    }
    let open = `<${tag}`;
    if (tag === 'span' || tag === 'mark') {
      const cls = /class\s*=\s*"([^"]*)"/i.exec(m[3] || '')?.[1] || '';
      const keep = cls.split(/\s+/).filter((c) => {
        const mm = /^(c|hl)-([a-z]+)$/.exec(c);
        return mm && COLORS.includes(mm[2]);
      });
      if (keep.length) open += ` class="${keep.join(' ')}"`;
    }
    out.push(`${open}>`);
    stack.push(tag);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}

/** Plain text (possibly with line breaks and blank-line paragraphs) to rich text. */
export function textToRich(text) {
  return String(text ?? '').replace(/\r/g, '').split(/\n\s*\n/)
    .map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${escapeText(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Rich text to plain text, for search, checks and content hashes. */
export function richToText(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h2|h3|li|blockquote)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
