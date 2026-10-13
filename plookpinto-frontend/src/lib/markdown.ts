/**
 * In-house Markdown parser for legal documents (DESIGN-V3 E.3). Pure, no dependency, never throws.
 * Supports a deliberately small subset: headings (h1-h3 only), paragraphs, one-level ul/ol, quotes,
 * hr, bold/italic, `code` (plain), `[label](url)` (label only), backslash escapes.
 */

export type MdSpan = { text: string; bold?: boolean; italic?: boolean };
export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3; spans: MdSpan[] }
  | { type: 'paragraph'; spans: MdSpan[] }
  | { type: 'ul'; items: MdSpan[][] }
  | { type: 'ol'; start: number; items: MdSpan[][] }
  | { type: 'quote'; spans: MdSpan[] }
  | { type: 'hr' };

const HEADING_RE = /^#{1,6}\s+(.+)$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const QUOTE_RE = /^>\s?(.*)$/;
const UL_RE = /^\s*[-*+]\s+(.+)$/;
const OL_RE = /^\s*(\d+)[.)]\s+(.+)$/;
const FENCE_RE = /^\s*```/;
const CONTINUATION_RE = /^ {2,}\S/;
/** Sticky regex for `[label](url)`; the URL is dropped, only the label is rendered. */
const LINK_RE = /\[([^\]\n]+)\]\(([^)\s]*)\)/y;

/** Characters that may be backslash-escaped (CommonMark-style punctuation subset). */
const ESCAPABLE = new Set(['\\', '`', '*', '_', '{', '}', '[', ']', '(', ')', '#', '+', '-', '.', '!', '>']);

/** Upper bound on how far a delimiter looks for its closing run (guards against O(n^2) on
 * pathological input with many unmatched markers in a 200 KB document). */
const MAX_DELIM_SCAN = 2000;

function isSpaceChar(c: string | undefined): boolean {
  return c === undefined || /\s/.test(c);
}

function isWordChar(c: string | undefined): boolean {
  return c !== undefined && /[\p{L}\p{M}\p{N}]/u.test(c);
}

function emit(out: MdSpan[], text: string, bold: boolean, italic: boolean): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && !!last.bold === bold && !!last.italic === italic) {
    last.text += text;
    return;
  }
  const span: MdSpan = { text };
  if (bold) span.bold = true;
  if (italic) span.italic = true;
  out.push(span);
}

/** Finds the index of a closing delimiter run `d` (exact run, non-empty inner text) starting the
 * search at `from`. Returns -1 when none is found within the scan window. */
function findClose(text: string, from: number, d: string): number {
  const ch = d[0];
  const limit = Math.min(text.length, from + MAX_DELIM_SCAN);
  let k = from;
  while (k < limit) {
    const c = text[k];
    if (c === '\\') {
      k += 2;
      continue;
    }
    if (
      c === ch &&
      k > from &&
      text.startsWith(d, k) &&
      !isSpaceChar(text[k - 1]) &&
      text[k + d.length] !== ch &&
      (ch !== '_' || !isWordChar(text[k + d.length]))
    ) {
      return k;
    }
    k++;
  }
  return -1;
}

function walkInline(text: string, bold: boolean, italic: boolean, out: MdSpan[]): void {
  let pending = '';
  const flush = () => {
    emit(out, pending, bold, italic);
    pending = '';
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // Backslash escape: `\*` -> literal `*`.
    if (ch === '\\' && i + 1 < text.length && ESCAPABLE.has(text[i + 1])) {
      pending += text[i + 1];
      i += 2;
      continue;
    }

    // Inline code: plain text, no further formatting inside.
    if (ch === '`') {
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        pending += text.slice(i + 1, close);
        i = close + 1;
        continue;
      }
      pending += ch;
      i++;
      continue;
    }

    // Link: keep label (with its own inline formatting), drop the URL.
    if (ch === '[') {
      LINK_RE.lastIndex = i;
      const m = LINK_RE.exec(text);
      if (m) {
        flush();
        walkInline(m[1], bold, italic, out);
        i += m[0].length;
        continue;
      }
      pending += ch;
      i++;
      continue;
    }

    // Emphasis: runs of 1-3 `*` or `_`.
    if (ch === '*' || ch === '_') {
      let r = 0;
      while (text[i + r] === ch) r++;
      const literalRun = r > 3 || (ch === '_' && isWordChar(text[i - 1]));
      if (!literalRun) {
        const d = ch.repeat(r);
        const canOpen = !isSpaceChar(text[i + r]);
        const close = canOpen ? findClose(text, i + r, d) : -1;
        if (close >= 0) {
          flush();
          walkInline(text.slice(i + r, close), bold || r >= 2, italic || r === 1 || r === 3, out);
          i = close + r;
          continue;
        }
      }
      // Unmatched or invalid: keep the markers literal.
      pending += ch.repeat(r);
      i += r;
      continue;
    }

    pending += ch;
    i++;
  }
  flush();
}

/** Inline parser: returns styled spans for one block's text. Pure. */
export function parseInline(text: string): MdSpan[] {
  const out: MdSpan[] = [];
  try {
    walkInline(String(text ?? ''), false, false, out);
  } catch {
    return [{ text: String(text ?? '') }];
  }
  return out;
}

interface ListState {
  ordered: boolean;
  start: number;
  items: string[];
}

function parseBlocks(src: string): MdBlock[] {
  const normalised = String(src ?? '')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ');
  const lines = normalised.split('\n');

  const blocks: MdBlock[] = [];
  const st: { para: string[]; quote: string[]; list: ListState | null } = {
    para: [],
    quote: [],
    list: null,
  };
  let inFence = false;

  const flushPara = () => {
    if (st.para.length) {
      blocks.push({ type: 'paragraph', spans: parseInline(st.para.join(' ')) });
      st.para = [];
    }
  };
  const flushQuote = () => {
    if (st.quote.length) {
      blocks.push({ type: 'quote', spans: parseInline(st.quote.join('\n')) });
      st.quote = [];
    }
  };
  const flushList = () => {
    const list = st.list;
    if (list) {
      const items = list.items.map((item) => parseInline(item));
      blocks.push(list.ordered ? { type: 'ol', start: list.start, items } : { type: 'ul', items });
      st.list = null;
    }
  };
  const flushAll = () => {
    flushPara();
    flushQuote();
    flushList();
  };

  for (const line of lines) {
    if (inFence) {
      if (FENCE_RE.test(line)) {
        inFence = false;
        continue;
      }
      // Fenced code: raw text, one paragraph per line, no inline parsing.
      if (line.trim() !== '') blocks.push({ type: 'paragraph', spans: [{ text: line }] });
      continue;
    }

    if (FENCE_RE.test(line)) {
      flushAll();
      inFence = true;
      continue;
    }

    if (line.trim() === '') {
      flushAll();
      continue;
    }

    const quote = QUOTE_RE.exec(line);
    if (quote) {
      flushPara();
      flushList();
      st.quote.push(quote[1]);
      continue;
    }
    flushQuote();

    if (HR_RE.test(line)) {
      flushAll();
      blocks.push({ type: 'hr' });
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushAll();
      const hashes = /^#+/.exec(line)?.[0].length ?? 1;
      const level = Math.min(hashes, 3) as 1 | 2 | 3;
      const content = heading[1].replace(/\s+#+\s*$/, '').trim();
      blocks.push({ type: 'heading', level, spans: parseInline(content) });
      continue;
    }

    const ul = UL_RE.exec(line);
    const ol = ul ? null : OL_RE.exec(line);
    if (ul) {
      flushPara();
      if (!st.list || st.list.ordered) {
        flushList();
        st.list = { ordered: false, start: 1, items: [] };
      }
      st.list.items.push(ul[1].trim());
      continue;
    }
    if (ol) {
      flushPara();
      if (!st.list || !st.list.ordered) {
        flushList();
        st.list = { ordered: true, start: parseInt(ol[1], 10), items: [] };
      }
      st.list.items.push(ol[2].trim());
      continue;
    }

    // Indented, non-marker line directly under a list item continues that item.
    if (st.list && CONTINUATION_RE.test(line) && st.list.items.length > 0) {
      st.list.items[st.list.items.length - 1] += ' ' + line.trim();
      continue;
    }

    flushList();
    st.para.push(line.trim());
  }

  flushAll();
  return blocks;
}

/** Block parser. Pure; never throws (falls back to a single plain paragraph). */
export function parseMarkdown(src: string): MdBlock[] {
  try {
    return parseBlocks(src);
  } catch {
    return [{ type: 'paragraph', spans: [{ text: String(src ?? '') }] }];
  }
}
