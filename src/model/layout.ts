// Helpers for drawing a parsed song: bar widths, how each bar fits its chords, bar line signs and caret
// positions. A port of Holst's SheetLayout.swift and SheetBarLines.swift.

import { ChordDisplay, busySizes, placeChord, type ChordGeometry, type ChordParts, type PartSizes } from './display';
import {
  FONT,
  chordEm as metricsChordEm,
  makeMetrics,
  measureText,
  rightBearing,
  rowSlashDepth,
  type SheetMetrics,
  type SheetTuning,
} from './metrics';
import { barItems, type Bar, type BarEnd, type BarItem, type BarStart, type Row, type RowNote, type TimeSignature } from './sheet';

/** A row of the drawn sheet: a typed row, which page breaks never split unless taller than a page. */
export interface SheetRow {
  bars: Bar[];
  /** The bars cut into lines of at most `AS_TYPED_MAX_BARS` bars. None for a row of notes only. */
  lines: Bar[][];
  notes: RowNote[];
  blankLinesBefore: number;
  line: number;
}

export const AS_TYPED_MAX_BARS = 8;
export const MIN_FIT_PERCENT = 60;

/** The most bars drawn side by side; a typed row with more wraps after this many. */
export function cutBars(bars: Bar[]): Bar[][] {
  const lines: Bar[][] = [];
  for (let i = 0; i < bars.length; i += AS_TYPED_MAX_BARS) lines.push(bars.slice(i, i + AS_TYPED_MAX_BARS));
  return lines;
}

export function sheetRows(rows: Row[]): SheetRow[] {
  return rows.map((r) => ({ bars: r.bars, lines: cutBars(r.bars), notes: r.notes, blankLinesBefore: r.blankLinesBefore, line: r.line }));
}

/** True when a bar line on the left of the bar is drawn: on a line's first bar, or a repeat start anywhere. */
export function showsStart(bar: Bar, indexInLine: number): boolean {
  return indexInLine === 0 || bar.start === 'repeatStart';
}

/** True when the time signature is drawn before the bar's repeat-start sign. */
export function timeBeforeRepeatStart(bar: Bar): boolean {
  return bar.timeSignature !== null && bar.start === 'repeatStart';
}

// MARK: Widths

const NARROW_EM = 0.3;
const WIDE_EM = 0.66;
const CHAR_EM: Record<string, number> = {
  i: 0.26, j: 0.26, l: 0.26, I: 0.3, t: 0.35, f: 0.37, r: 0.42, '1': 0.42,
  m: 0.9, M: 0.92, W: 0.95, w: 0.85, '%': 1,
  '♭': 0.43, '♯': 0.48, '°': 0.46, '-': 0.47, '^': 0.48, '(': 0.37, ')': 0.37, '/': 0.38,
  ',': NARROW_EM, '.': NARROW_EM, ' ': 0.25,
  a: 0.57, b: 0.62, c: 0.55, d: 0.62, e: 0.59, g: 0.63, h: 0.61, k: 0.57, n: 0.61, o: 0.61, p: 0.62,
  q: 0.62, s: 0.55, u: 0.61, v: 0.56, x: 0.56, y: 0.56, z: 0.53,
  A: 0.74, B: 0.66, C: 0.74, D: 0.72, E: 0.61, F: 0.59, G: 0.75, H: 0.75, N: 0.75, O: 0.78, X: 0.7,
};

/** Estimated width of a text in em of the system font. */
export function textWidthEm(text: string): number {
  let total = 0;
  for (const c of text) total += CHAR_EM[c] ?? WIDE_EM;
  return total;
}

export const SLOT_PADDING_EM = 0.35;
export const PACKED_SLOT_PADDING_EM = 0.12;
export const STAFF_PADDING_EM = 0.5;
/** The room before a bar's first chord after a plain bar line. */
export const STAFF_LEAD_EM = 0.3;
export const PACKED_STAFF_PADDING_EM = 0.18;
export const TIME_SIGNATURE_LEAD_EM = 0.2;
export const TIME_SIGNATURE_EM = 0.65;
export const TIME_SIGNATURE_GAP_EM = 0.3;
const TIME_BEFORE_REPEAT_EM = 2.6;
const PACKED_REPEAT_CLEARANCE_SAVING_EM = 0.13;
const ROOM_SAFETY = 0.94;
const ENDING_INSET_EM = 0.4;
const TIMES_PADDING_EM = 0.3;
const NOTE_EM = 0.8;
const NOTE_PADDING_EM = 1.0;

/** Room for a time signature's numerals: one numeral's for each digit of the longer. */
export function timeNumeralsEm(time: TimeSignature): number {
  return TIME_SIGNATURE_EM * Math.max(String(time.upper).length, String(time.lower).length);
}

/**
 * How one bar fits its chords in its column: normal margins and gaps at full size, tighter margins and gaps,
 * then smaller raised parts and slash chords (`busy`, 0 to 1), and only then a smaller chord font.
 */
export interface BarFit {
  marginEm: number;
  gapEm: number;
  scale: number;
  busy: number;
  /** How far below the baseline a slash chord may reach, in chord em; null for the row's. */
  slashDepth: number | null;
}

export const NORMAL_FIT: BarFit = { marginEm: STAFF_PADDING_EM, gapEm: SLOT_PADDING_EM, scale: 1, busy: 0, slashDepth: null };

export const isPacked = (fit: BarFit) => fit.marginEm < STAFF_PADDING_EM - 1e-6;

/** How bars are measured: what each item shows and in which parts, and how the chord and note fonts measure. */
export class ItemMeasure {
  sizes: PartSizes;
  tuning: SheetTuning;
  capHeight: number;
  slashDepth: number;
  chordFactor: number;
  noteFactor: number;
  chordEm: number;
  isRoman: boolean;

  constructor(
    readonly display: ChordDisplay,
    metrics: SheetMetrics = makeMetrics(),
  ) {
    this.isRoman = display.isRoman;
    const factor = this.isRoman ? FONT.romanWidthFactor : FONT.widthFactor;
    this.chordFactor = factor;
    this.noteFactor = factor;
    this.chordEm = metricsChordEm(metrics);
    this.tuning = metrics.tuning;
    // Petaluma Text's ♭ and ♯ are already sized against the script's letters.
    this.sizes = { accidental: 1, raised: metrics.tuning.raisedSize, slashChord: metrics.tuning.slashChordSize };
    this.capHeight = metrics.capHeight;
    this.slashDepth = rowSlashDepth(metrics);
  }

  private copy(): ItemMeasure {
    return Object.assign(Object.create(ItemMeasure.prototype) as ItemMeasure, this);
  }

  text(item: BarItem): string {
    return this.display.text(item);
  }

  parts(item: BarItem): ChordParts {
    return this.display.parts(item);
  }

  /** The same with the chords `scale` times their size. */
  scaled(scale: number): ItemMeasure {
    const result = this.copy();
    result.chordEm *= scale;
    return result;
  }

  withSlashDepth(depth: number): ItemMeasure {
    const result = this.copy();
    result.slashDepth = depth;
    return result;
  }

  /** The same with a busy bar's smaller raised parts and slash chords. */
  busy(busy: number): ItemMeasure {
    const result = this.copy();
    result.sizes = busySizes(this.sizes, busy, this.tuning.busyPartFloor);
    return result;
  }

  chordWidth(text: string): number {
    return measureText(text, true) ?? textWidthEm(text) * this.chordFactor;
  }

  noteWidth(text: string): number {
    return textWidthEm(text) * this.noteFactor;
  }

  geometry(item: BarItem): ChordGeometry {
    return placeChord(this.parts(item), this.sizes, this.tuning, this.capHeight, this.slashDepth, rightBearing, (t) => this.chordWidth(t));
  }

  /** An item's width in chord em, each part at its size. */
  itemWidth(item: BarItem): number {
    return this.geometry(item).width;
  }
}

export function plainMeasure(): ItemMeasure {
  return new ItemMeasure(new ChordDisplay());
}

export function itemsWidth(items: BarItem[], text: ItemMeasure, gapEm = SLOT_PADDING_EM, trailing = true): number {
  // As the page draws them: a chord, a gap, then its slashes with smaller gaps between.
  const slash = text.chordWidth('/');
  const slashGap = Math.min(0.3, gapEm);
  let width = 0;
  items.forEach((item, index) => {
    const continuation = item.kind.type === 'continuation';
    const slashes = Math.max(0, continuation ? item.beats : item.beats - 1);
    const after = trailing || index + 1 < items.length ? gapEm : 0;
    const chord = continuation ? 0 : text.itemWidth(item) + (slashes > 0 ? gapEm : 0);
    width += chord + slashes * slash + Math.max(0, slashes - 1) * slashGap + after;
  });
  return width;
}

/** Room a bar's chords need side by side, in chord em (2 for a bar without chords). */
export function chordsWidth(bar: Bar, text: ItemMeasure): number {
  return bar.content.type === 'items' ? itemsWidth(bar.content.items, text) : 2;
}

export function itemsBeats(items: BarItem[]): number {
  return items.reduce((s, i) => s + i.beats, 0);
}

function chordLinesNeedEm(bar: Bar, lines: BarItem[][], text: ItemMeasure): number {
  const chords = lines.length === 0 ? chordsWidth(bar, text) : Math.max(0, ...lines.map((l) => itemsWidth(l, text)));
  return fixedWidth(bar) + (chords * text.chordEm) / ROOM_SAFETY;
}

/** The width a bar needs at 100%, in sheet em, with everything side by side. */
export function needEm(bar: Bar, text: ItemMeasure): number {
  const items = barItems(bar);
  let need = chordLinesNeedEm(bar, items.length === 0 ? [] : [items], text);
  const label = bar.ending?.isStart ? ENDING_INSET_EM + text.tuning.numberSize * text.chordWidth(bar.ending.label) : 0;
  const times = bar.repeatTimes !== null ? TIMES_PADDING_EM + text.tuning.numberSize * text.chordWidth(`x${bar.repeatTimes}`) : 0;
  if (label > 0 || times > 0) need = Math.max(need, (label + times) / ROOM_SAFETY);
  const words = bar.notes.flatMap((n) => n.split(/\s+/u).filter((w) => w !== ''));
  if (words.length > 0) need = Math.max(need, (NOTE_PADDING_EM + NOTE_EM * Math.max(...words.map((w) => text.noteWidth(w)))) / ROOM_SAFETY);
  return need;
}

/** Equal widths across the row: a quarter of the row for up to four bars, left-aligned; otherwise split equally. */
export function barWidths(bars: Bar[], widthEm: number): number[] {
  if (bars.length === 0) return [];
  const column = widthEm / Math.max(4, bars.length);
  return bars.map(() => column);
}

/** How one bar fits in `columnEm`: normal, packed whitespace, smaller raised parts, then a smaller font. */
export function barFit(bar: Bar, columnEm: number, base: ItemMeasure, reach: Reach | null = null, slashDepth: number | null = null): BarFit {
  const text = slashDepth !== null ? base.withSlashDepth(slashDepth) : base;
  const items = barItems(bar);
  if (items.length === 0) return { ...NORMAL_FIT, slashDepth };
  const normalRoom = columnEm - fixedWidth(bar, false, reach);
  const normalNeed = (itemsWidth(items, text, SLOT_PADDING_EM, false) * text.chordEm) / ROOM_SAFETY;
  if (normalNeed <= normalRoom + 1e-9) return { ...NORMAL_FIT, slashDepth };
  const packedRoom = Math.max(0.5, columnEm - fixedWidth(bar, true, reach));
  const need = (busy: number) => (itemsWidth(items, text.busy(busy), PACKED_SLOT_PADDING_EM, false) * text.chordEm) / ROOM_SAFETY;
  const fit = (scale = 1, busy = 0): BarFit => ({ marginEm: PACKED_STAFF_PADDING_EM, gapEm: PACKED_SLOT_PADDING_EM, scale, busy, slashDepth });
  if (need(0) <= packedRoom + 1e-9) return fit();
  const smallest = need(1);
  if (!(smallest <= packedRoom + 1e-9)) return fit(Math.max(0.2, packedRoom / smallest), 1);
  // The least shrinking of the raised parts and slash chords that fits.
  let low = 0;
  let high = 1;
  for (let k = 0; k < 12; k++) {
    const mid = (low + high) / 2;
    if (need(mid) <= packedRoom + 1e-9) high = mid;
    else low = mid;
  }
  return fit(1, high);
}

/** Room in a bar that doesn't hold chords, in sheet em, for signs that reach `reach` into it. */
export function fixedWidth(bar: Bar, packed = false, reach: Reach | null = null): number {
  const room = insets(bar, reach ?? ownBarReach(bar), packed);
  return room.left + room.right;
}

export function hasInvalid(bar: Bar): boolean {
  return barItems(bar).some((i) => i.kind.type === 'invalid');
}

/** Character offset (UTF-16) in `text` of a 1-based line and column (in characters), clamped to the text. */
export function textOffset(text: string, line: number, column: number): number {
  const lines = text.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(line - 1, lines.length); i++) offset += lines[i]!.length + 1;
  const lineChars = Array.from(lines[line - 1] ?? '');
  const prefix = lineChars.slice(0, Math.max(0, column - 1)).join('');
  return Math.min(text.length, offset + prefix.length);
}

// MARK: - Bar lines

export type BarLinePart = 'thin' | 'thick' | 'dots';

export const THIN_EM = 0.12;
export const THICK_EM = 0.26;
export const DOTS_EM = 0.22;
export const PART_GAP_EM = 0.1;
const SIGN_CLEARANCE_EM = 0.44;
const PACKED_SIGN_CLEARANCE_EM = 0.35;

export function partWidthEm(part: BarLinePart): number {
  return part === 'thin' ? THIN_EM : part === 'thick' ? THICK_EM : DOTS_EM;
}

/** The parts drawn on one grid line, left to right, and the part centred on the line (null: the middle). */
export interface BarLineSign {
  parts: BarLinePart[];
  anchor: number | null;
}

function sign(parts: BarLinePart[]): BarLineSign {
  const anchor = parts.indexOf('thick');
  return { parts, anchor: anchor < 0 ? null : anchor };
}

export function signWidthEm(s: BarLineSign): number {
  return s.parts.reduce((t, p) => t + partWidthEm(p), 0) + PART_GAP_EM * Math.max(0, s.parts.length - 1);
}

export function signLeftEm(s: BarLineSign): number {
  if (s.anchor === null) return signWidthEm(s) / 2;
  let left = 0;
  for (let k = 0; k < s.anchor; k++) left += partWidthEm(s.parts[k]!) + PART_GAP_EM;
  return left + partWidthEm(s.parts[s.anchor]!) / 2;
}

export function signRightEm(s: BarLineSign): number {
  return signWidthEm(s) - signLeftEm(s);
}

export function startParts(start: BarStart): BarLinePart[] {
  switch (start) {
    case 'single':
      return ['thin'];
    case 'double':
      return ['thin', 'thin'];
    case 'repeatStart':
      return ['thick', 'thin', 'dots'];
  }
}

export function endParts(end: BarEnd): BarLinePart[] {
  switch (end) {
    case 'single':
      return ['thin'];
    case 'double':
      return ['thin', 'thin'];
    case 'final':
      return ['thin', 'thick'];
    case 'repeatEnd':
      return ['dots', 'thin', 'thick'];
  }
}

/** The sign on the grid line between `left` and `right` (null at a row's ends). */
export function barLineBetween(left: Bar | null, right: Bar | null, rightIndex: number): BarLineSign | null {
  const start = right && showsStart(right, rightIndex) && !timeBeforeRepeatStart(right) ? startParts(right.start) : null;
  if (!left) return start ? sign(start) : null;
  let parts = endParts(left.end);
  if (start) {
    // `:||:` shares its thick stroke; a plain end before `|:` is not drawn.
    if (left.end === 'single') parts = [];
    if (parts[parts.length - 1] === 'thick' && start[0] === 'thick') parts = parts.slice(0, -1);
    parts = [...parts, ...start];
  }
  return sign(parts);
}

export interface Reach {
  left: number;
  right: number;
}

/** The farthest signs reach into each column, by row grid (a row of up to four bars uses quarter columns). */
export class ColumnSigns {
  reachByGrid = new Map<number, Reach[]>();

  reach(index: number, count: number): Reach {
    return this.reachByGrid.get(Math.max(4, count))?.[index] ?? { left: 0, right: 0 };
  }
}

export function columnSigns(lines: Bar[][]): ColumnSigns {
  const result = new ColumnSigns();
  for (const bars of lines) {
    if (bars.length === 0) continue;
    const key = Math.max(4, bars.length);
    const columns = result.reachByGrid.get(key) ?? Array.from({ length: key }, () => ({ left: 0, right: 0 }));
    ownLineReach(bars).forEach((r, i) => {
      columns[i]!.left = Math.max(columns[i]!.left, r.left);
      columns[i]!.right = Math.max(columns[i]!.right, r.right);
    });
    result.reachByGrid.set(key, columns);
  }
  return result;
}

/** How far the signs of one line reach into each of its bars. */
export function ownLineReach(bars: Bar[]): Reach[] {
  return bars.map((bar, i) => {
    const before = barLineBetween(i > 0 ? bars[i - 1]! : null, bar, i);
    const after = barLineBetween(bar, i + 1 < bars.length ? bars[i + 1]! : null, i + 1);
    return { left: timeBeforeRepeatStart(bar) ? 0 : before ? signRightEm(before) : 0, right: after ? signLeftEm(after) : 0 };
  });
}

export interface BarInsets {
  left: number;
  right: number;
}

/** The room around a bar's chords for signs that reach `reach` into it. */
export function insets(bar: Bar, reach: Reach, packed = false): BarInsets {
  const margin = packed ? PACKED_STAFF_PADDING_EM : STAFF_PADDING_EM;
  const clearance = packed ? PACKED_SIGN_CLEARANCE_EM : SIGN_CLEARANCE_EM;
  const room = (r: number, m: number) => Math.max(m, r + clearance);
  // After a plain bar line chords start closer than after a sign.
  const plain = reach.left <= THIN_EM / 2 + 1e-9;
  let left = plain ? Math.min(margin, reach.left + STAFF_LEAD_EM) : room(reach.left, margin);
  const time = bar.timeSignature;
  if (time && timeBeforeRepeatStart(bar)) {
    left = (packed ? TIME_BEFORE_REPEAT_EM - PACKED_REPEAT_CLEARANCE_SAVING_EM : TIME_BEFORE_REPEAT_EM) + timeNumeralsEm(time) - TIME_SIGNATURE_EM;
  } else if (time) {
    left = reach.left + TIME_SIGNATURE_LEAD_EM + timeNumeralsEm(time) + TIME_SIGNATURE_GAP_EM;
  }
  return { left, right: room(reach.right, margin) };
}

/** The reach of a bar's own signs, as if it were inside a row. */
export function ownBarReach(bar: Bar): Reach {
  const start = bar.start === 'repeatStart' && !timeBeforeRepeatStart(bar) ? signRightEm(sign(startParts('repeatStart'))) : THIN_EM / 2;
  return { left: start, right: signLeftEm(sign(endParts(bar.end))) };
}

