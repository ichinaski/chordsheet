// The song as text: header lines (`Title:`, `Artist:`, `Notes:`, `Key:`) on top of the body. A port of
// Holst's SheetText.swift and the header lines of SheetDetails.swift. In the app the header lines are
// fields; they're read out of the text when typed or pasted, and written back for the .chordsheet file
// and the link.

import { keyShortName, parseKey, type MusicalKey } from './music';

export interface SheetDetails {
  title: string;
  artist: string;
  /** Free text, one line, printed at the right of the header ("Live · ♩ = 120 · Capo 2"). */
  notes: string;
  /** Drives Roman numerals and spelling. Never printed. */
  key: MusicalKey | null;
}

export type SheetHeaderLine =
  | { type: 'title'; value: string }
  | { type: 'artist'; value: string }
  | { type: 'notes'; value: string }
  | { type: 'key'; value: MusicalKey }
  /** A details line whose value can't be read; it stays in the text. */
  | { type: 'unreadable'; label: string; value: string };

/** Line breaks as `\n`, for text from files and the clipboard. */
export function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

export function textLines(text: string): string[] {
  return normalizeLineBreaks(text).split('\n');
}

const isBlank = (line: string) => line.trim() === '';

/** Words that name a section, for lines like `Verse 1:` or `CHORUS`. */
export const SECTION_WORDS = new Set([
  'intro', 'verse', 'prechorus', 'chorus', 'postchorus', 'refrain', 'bridge', 'interlude', 'instrumental',
  'solo', 'solos', 'break', 'breakdown', 'outro', 'coda', 'tag', 'hook', 'vamp', 'head',
]);

/**
 * A `Label: value` line ChordSheet has no field for, like `Tempo: 120` or `Capo: 2`: one word, a value, and
 * not a section (`Intro: C G Am F`) or a repeat sign (`C :|`). Not in Holst: opening a link or a file drops
 * these from the header, so texts from other apps (ChordWave) open cleanly.
 */
export function isExtraHeaderLine(line: string): boolean {
  const m = /^\s*([A-Za-z][A-Za-z-]*)\s*:(?!\|)\s*\S/u.exec(line);
  return m !== null && !SECTION_WORDS.has(m[1]!.toLowerCase().replace(/-/gu, ''));
}

/** Any header line: `Title:`, `Artist:`, `Notes:` or `Key:` (any case, spaces around the colon). */
export function readAnyHeaderLine(line: string): SheetHeaderLine | null {
  const m = /^\s*(title|artist|notes|key)\s*:(.*)$/is.exec(line);
  if (!m) return null;
  const label = m[1]!;
  const value = m[2]!.trim();
  switch (label.toLowerCase()) {
    case 'title':
      return { type: 'title', value };
    case 'artist':
      return { type: 'artist', value };
    case 'notes':
      return { type: 'notes', value };
    default: {
      const key = parseKey(value);
      return key ? { type: 'key', value: key } : { type: 'unreadable', label, value };
    }
  }
}

/**
 * Splits a full text into details and body; the blank lines after the header are dropped, and so are header
 * lines with no field (`Tempo: 120`, see isExtraHeaderLine).
 */
export function splitSheetText(text: string): { details: Partial<SheetDetails>; body: string } {
  const all = textLines(text);
  const details: Partial<SheetDetails> = {};
  let found = false;
  let i = 0;
  for (; i < all.length; i++) {
    const line = all[i]!;
    if (isBlank(line)) continue;
    const header = readAnyHeaderLine(line);
    if (!header && isExtraHeaderLine(line)) {
      found = true;
      continue;
    }
    if (!header || header.type === 'unreadable') break;
    found = true;
    if (header.type === 'key') details.key = header.value;
    else details[header.type] = header.value;
  }
  if (!found) return { details: {}, body: normalizeLineBreaks(text) };
  let rest = all.slice(i);
  while (rest.length > 0 && isBlank(rest[0]!)) rest = rest.slice(1);
  return { details, body: rest.join('\n') };
}

/** One line, for a header value: line breaks become spaces. */
function oneLine(value: string): string {
  return value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** The full text: header lines (only those with a value), a blank line, then the body. */
export function composeSheetText(details: SheetDetails, body: string): string {
  const header: string[] = [];
  const title = oneLine(details.title);
  const artist = oneLine(details.artist);
  const notes = oneLine(details.notes);
  if (title) header.push(`Title: ${title}`);
  if (artist) header.push(`Artist: ${artist}`);
  if (notes) header.push(`Notes: ${notes}`);
  if (details.key) header.push(`Key: ${keyShortName(details.key, true)}`);
  if (header.length === 0) return body;
  return body ? `${header.join('\n')}\n\n${body}` : header.join('\n');
}


/**
 * How many lines at the top of `next` an edit from `prev` finished: those ended by a line break the edit
 * inserted (Return after the line, or a multi-line paste). 0 while a line is being typed.
 */
export function finishedLines(prev: string, next: string): number {
  const a = Array.from(normalizeLineBreaks(prev));
  const b = Array.from(normalizeLineBreaks(next));
  let prefix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < Math.min(a.length, b.length) - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const inserted = b.slice(prefix, b.length - suffix);
  const last = inserted.lastIndexOf('\n');
  if (last < 0) return 0;
  return b.slice(0, prefix + last + 1).filter((c) => c === '\n').length;
}

export interface TakenHeader {
  details: Partial<SheetDetails>;
  body: string;
}

/**
 * Takes header lines off the top of the editor's text, as the user finishes them. A line with a value that
 * can't be read stays, and ends the header. Only the first `limit` lines are taken (by default all but the
 * last, which is the one being typed). Null when none is taken.
 */
export function takeHeader(body: string, limit?: number): TakenHeader | null {
  const all = textLines(body);
  const details: Partial<SheetDetails> = {};
  let count = 0;
  let i = 0;
  const end = Math.min(all.length, limit ?? all.length - 1);
  while (i < end) {
    const line = all[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    const header = readAnyHeaderLine(line);
    if (!header || header.type === 'unreadable') break;
    if (header.type === 'key') details.key = header.value;
    else details[header.type] = header.value;
    count = i + 1;
    i++;
  }
  if (count === 0) return null;
  let rest = all.slice(count);
  while (rest.length > 1 && isBlank(rest[0]!)) rest = rest.slice(1);
  if (rest.length === 1 && isBlank(rest[0]!)) rest = [];
  return { details, body: rest.join('\n') };
}

/** The file name from the title, without an extension: "Autumn Leaves" → "autumn-leaves"; "sheet" without one. */
export function fileStem(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
  return slug || 'sheet';
}

export function fileName(title: string, extension: string): string {
  return `${fileStem(title)}.${extension}`;
}

/** The file for one page image: "name.png", or "name – Page 2.png" when the sheet has several pages. */
export function pageFileName(stem: string, page: number, count: number): string {
  return count > 1 ? `${stem} – Page ${page}.png` : `${stem}.png`;
}
