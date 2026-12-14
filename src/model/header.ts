// The printed header: the artist at the left, the title in the middle, the notes at the right, in one row.
// Sizes are in em of the sheet's text size. A port of SheetHeader in Holst's SheetDetails.swift.

import { FONT, measureText, TUNING, type SheetTuning } from './metrics';
import { textWidthEm } from './layout';

export type HeaderSlot = 'artist' | 'title' | 'notes';

export interface HeaderItem {
  slot: HeaderSlot;
  /** The text, cut with an ellipsis when it can't fit; a long text wraps onto lines split by "\n". */
  text: string;
  /** Size in em of the sheet's text, after any shrinking. */
  sizeEm: number;
  bold: boolean;
  /** The room the row allotted this text, in em; the painter narrows it to fit. */
  roomEm: number;
}

export interface HeaderRow {
  items: HeaderItem[];
  /** The row's height in em: its largest text and a little air. */
  heightEm: number;
}

export interface SheetHeaderText {
  title: string;
  artist: string;
  notes: string;
}

export const TITLE_EM = 1.45;
export const ARTIST_EM = 1.0;
export const NOTES_EM = 0.85;
export const HEADER_LINE_RATIO = 1.25;
const SMALLEST = 0.75;
const GAP_EM = 1.0;
const TITLE_LINES = 3;
const SIDE_LINES = 3;

const clean = (text: string) => text.trim();

export function headerIsEmpty(h: SheetHeaderText): boolean {
  return clean(h.title) === '' && clean(h.artist) === '' && clean(h.notes) === '';
}

export const itemLines = (item: HeaderItem) => item.text.split('\n');

/** Measures a header text in em of its own font size (a fake bold is a hair wider). */
export function headerMeasure(text: string, bold: boolean): number {
  const width = measureText(text, false);
  if (width !== null) return width + (bold && text !== '' && !FONT.hasBold ? 0.03 : 0);
  return textWidthEm(text) * FONT.widthFactor * (bold ? 1.1 : 1);
}

/**
 * The row's texts in `widthEm`: the artist at the left, the title centred and the notes at the right. The
 * title comes first: when texts would collide the artist and the notes give way down to a fifth of the row
 * each. A text that doesn't fit wraps onto up to three lines, then shrinks and is cut with … last.
 */
export function headerRow(h: SheetHeaderText, widthEm: number, tuning: SheetTuning = TUNING): HeaderRow | null {
  if (headerIsEmpty(h)) return null;
  const width = Math.max(1, widthEm);
  const natural = (item: HeaderItem) => Math.max(0, ...itemLines(item).map((line) => headerMeasure(line, item.bold) * item.sizeEm * 1.02));
  const entry = (slot: HeaderSlot, text: string, em: number, relative: number, bold: boolean): HeaderItem | null => {
    const t = clean(text);
    return t === '' ? null : { slot, text: t, sizeEm: em * relative, bold, roomEm: Infinity };
  };
  let artist = entry('artist', h.artist, ARTIST_EM, tuning.artistSize, false);
  let title = entry('title', h.title, TITLE_EM, tuning.titleSize, true);
  let notes = entry('notes', h.notes, NOTES_EM, tuning.notesSize, false);
  const titleWidth = title ? natural(title) : 0;
  const budget = (width - titleWidth) / 2 - GAP_EM;
  const collides = (artist ? natural(artist) : 0) > budget || (notes ? natural(notes) : 0) > budget;
  const fit = (item: HeaderItem | null, room: number) => (item ? wrapped(item, room, SIDE_LINES, natural) : null);
  if (!title) {
    // Without a title the two sides share the row.
    const widths = [artist, notes].filter((x): x is HeaderItem => x !== null).map(natural);
    if (widths.length === 2 && widths[0]! + widths[1]! + GAP_EM > width) {
      artist = fit(artist, (width - GAP_EM) / 2);
      notes = fit(notes, (width - GAP_EM) / 2);
    } else {
      const a = artist ? natural(artist) : 0;
      const n = notes ? natural(notes) : 0;
      artist = fit(artist, width - (n > 0 ? n + GAP_EM : 0));
      notes = fit(notes, width - (a > 0 ? a + GAP_EM : 0));
    }
  } else if (collides) {
    const cap = Math.max(budget, width / 5);
    const sides = [artist, notes] as const;
    const side = () => Math.max(artist ? natural(artist) : 0, notes ? natural(notes) : 0);
    artist = fit(sides[0], cap);
    notes = fit(sides[1], cap);
    title = wrapped(title, width - 2 * (side() + (side() > 0 ? GAP_EM : 0)), TITLE_LINES, natural);
    // A wrapped title is narrower: the sides take back the room it left.
    const left = (width - natural(title)) / 2 - GAP_EM;
    if (left > cap) {
      artist = fit(sides[0], left);
      notes = fit(sides[1], left);
    }
    const room = side();
    if (room > 0) {
      if (artist) artist.roomEm = room;
      if (notes) notes.roomEm = room;
    }
  } else {
    artist = fit(artist, budget);
    notes = fit(notes, budget);
    title = wrapped(title, width, TITLE_LINES, natural);
  }
  const items = [artist, title, notes].filter((x): x is HeaderItem => x !== null);
  // Every text starts on the largest one's first line; further lines follow at each text's own size.
  const first = Math.max(...items.map((i) => i.sizeEm));
  const height = Math.max(...items.map((i) => first + (itemLines(i).length - 1) * i.sizeEm));
  return { items, heightEm: height * HEADER_LINE_RATIO };
}

/** The text in `room`: on one line, or wrapped at words onto up to `most` balanced lines, shrunk and then cut. */
function wrapped(item: HeaderItem, roomIn: number, most: number, natural: (i: HeaderItem) => number): HeaderItem {
  const room = Math.max(1, roomIn);
  const words = item.text.split(/\s+/u).filter((w) => w !== '');
  const width = (text: string) => natural({ ...item, text });
  const widest = (lines: string[]) => Math.max(...lines.map(width));
  const greedy = (ws: string[], count: number): string[] => {
    const lines: string[] = [];
    for (const word of ws) {
      const last = lines[lines.length - 1];
      if (last !== undefined && (lines.length === count || width(last + ' ' + word) <= room)) lines[lines.length - 1] = last + ' ' + word;
      else lines.push(word);
    }
    return lines;
  };
  // The split of `ws` into `count` lines with the narrowest widest line.
  const balanced = (ws: string[], count: number): string[] => {
    if (count <= 1 || ws.length <= 1) return [ws.join(' ')];
    if (ws.length > 24) return greedy(ws, count);
    let best: string[] | null = null;
    let bestWidth = Infinity;
    for (let cut = 1; cut < ws.length; cut++) {
      const candidate = [ws.slice(0, cut).join(' '), ...balanced(ws.slice(cut), count - 1)];
      const w = widest(candidate);
      if (w < bestWidth) {
        best = candidate;
        bestWidth = w;
      }
    }
    return best!;
  };
  if (!(width(item.text) > room) || words.length <= 1) return { ...fitted(item, room, natural, true), roomEm: room };
  let lines = balanced(words, 2);
  for (let count = 2; count <= Math.max(2, most); count++) {
    lines = balanced(words, count);
    if (widest(lines) <= room) break;
  }
  const sizeEm = item.sizeEm * Math.max(SMALLEST, Math.min(1, room / widest(lines)));
  const text = lines.map((line) => fitted({ ...item, text: line, sizeEm }, room, natural, false).text).join('\n');
  return { ...item, text, sizeEm, roomEm: room };
}

/** The item shrunk (down to SMALLEST, unless `shrinks` is false) and then cut with … to take at most `room`. */
function fitted(itemIn: HeaderItem, roomIn: number, natural: (i: HeaderItem) => number, shrinks: boolean): HeaderItem {
  const item = { ...itemIn };
  const room = Math.max(1, roomIn);
  const width = natural(item);
  if (!(width > room)) return item;
  if (shrinks) item.sizeEm *= Math.max(SMALLEST, room / width);
  if (!(natural(item) > room)) return item;
  let text = Array.from(item.text);
  while (text.length > 1) {
    text = text.slice(0, -1);
    if (natural({ ...item, text: text.join('') + '…' }) <= room) break;
  }
  item.text = text.join('').trim() + '…';
  return item;
}
