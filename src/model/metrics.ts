// The numbers that shape the page (Holst's SheetTuning, shipped values) and the sizes of one laid-out sheet
// (SheetMetrics), plus the font facts the layout needs. Sizes are in em of the sheet's text unless said
// otherwise.

import type { SheetDensity, SheetFontSize, SheetRowGap } from './style';

/** Reference point size at scale 1 (scaled by the chosen font size). */
export const BASE_FONT_SIZE = 12;

export interface SheetTuning {
  marginNormalMM: number;
  marginCompactMM: number;
  headerGapEm: number;
  sectionGapEm: number;
  /** The height of a chord's capital letters as a fraction of the bar's height. */
  chordHeight: number;
  /** A chord's raised part (7, maj7, ♭9, sus4) and its root's accidental: their size against the chord. */
  raisedSize: number;
  accidentalSize: number;
  slashChordSize: number;
  slashSlant: number;
  bassTuck: number;
  /** In a busy bar, the raised part and slash chords shrink down to this size before the chord does. */
  busyPartFloor: number;
  smallPt: number;
  mediumPt: number;
  largePt: number;
  extraLargePt: number;
  titleSize: number;
  artistSize: number;
  notesSize: number;
  /** An ending's number and a repeat count: their size, and the air to the bracket or bar line. */
  numberSize: number;
  numberGapEm: number;
}

export const TUNING: SheetTuning = {
  marginNormalMM: 12,
  marginCompactMM: 5,
  headerGapEm: 1,
  sectionGapEm: 0,
  chordHeight: 0.85,
  raisedSize: 0.6,
  accidentalSize: 0.75,
  slashChordSize: 0.75,
  slashSlant: 0.35,
  bassTuck: 0.25,
  busyPartFloor: 0.55,
  smallPt: 14.5,
  mediumPt: 16.5,
  largePt: 18.5,
  extraLargePt: 20.5,
  titleSize: 1,
  artistSize: 1,
  notesSize: 1,
  numberSize: 0.7,
  numberGapEm: 0.2,
};

export function fontPoints(size: SheetFontSize, tuning: SheetTuning = TUNING): number {
  return { small: tuning.smallPt, medium: tuning.mediumPt, large: tuning.largePt, extraLarge: tuning.extraLargePt }[size];
}

export function fontScale(size: SheetFontSize, tuning: SheetTuning = TUNING): number {
  return fontPoints(size, tuning) / BASE_FONT_SIZE;
}

export function rowGapEm(gap: SheetRowGap): number {
  return { small: 1, medium: 2, large: 3 }[gap];
}

export function marginPoints(layout: SheetDensity, tuning: SheetTuning = TUNING): number {
  return ((layout === 'compact' ? tuning.marginCompactMM : tuning.marginNormalMM) * 72) / 25.4;
}

// MARK: - The font

/**
 * Facts about Petaluma Script, measured with Core Text as Holst does (SheetFontMetrics): how much wider it
 * runs than the system font the width table was measured on (Roman numerals run wider), and its capital
 * height. Fixed here so the layout is the same on every platform.
 */
export const FONT = {
  family: 'Petaluma Script',
  symbolFamily: 'Petaluma Text',
  widthFactor: 1.0092809425625922,
  romanWidthFactor: 1.379132867132867,
  capHeight: 0.758,
  /** The face has no bold: bold text is drawn twice a hair apart. */
  hasBold: false,
  /** Ascent and descent plus line gap, in em: the height of a line of text. */
  ascent: 0.8,
  descent: 0.2,
  lineGap: 0.25,
};

/**
 * Petaluma Script has no Δ ° − and fallbacks look mixed, so in chord names these come from Petaluma Text:
 * ♭ and ♯ at their own code points, the rest SMuFL chord-symbol glyphs. `scale` and `rise` size and lift a
 * glyph against the script's letters, in em of the text size.
 */
export const CHORD_SYMBOLS: Record<string, { glyph: string; scale: number; rise: number }> = {
  '♭': { glyph: '♭', scale: 1.1, rise: 0.2 },
  '♯': { glyph: '♯', scale: 1.05, rise: 0.3 },
  'Δ': { glyph: '', scale: 1.45, rise: 0 },
  '°': { glyph: '', scale: 0.75, rise: 0.44 },
  'ø': { glyph: '', scale: 1.3, rise: 0.04 },
  '−': { glyph: '', scale: 1.3, rise: 0.08 },
  '+': { glyph: '', scale: 1.3, rise: 0 },
};

export interface TextRun {
  text: string;
  symbol: { glyph: string; scale: number; rise: number } | null;
}

/** `text` split into runs. Only chord names get symbols: notes, lyrics and titles keep their characters. */
export function textRuns(text: string, chord: boolean): TextRun[] {
  const chars = Array.from(text);
  if (!chord || !chars.some((c) => CHORD_SYMBOLS[c])) return [{ text, symbol: null }];
  const runs: TextRun[] = [];
  for (const c of chars) {
    const symbol = CHORD_SYMBOLS[c];
    if (symbol) runs.push({ text: c, symbol });
    else if (runs.length > 0 && runs[runs.length - 1]!.symbol === null) runs[runs.length - 1]!.text += c;
    else runs.push({ text: c, symbol: null });
  }
  return runs;
}

/** Measures text in the page font, in em of its size. The browser sets one up once the fonts load. */
export interface FontMeasurer {
  /** Width of `text` in Petaluma Script (one run, no chord symbols). */
  width(text: string): number;
  /** Width of a Petaluma Text glyph. */
  symbolWidth(glyph: string): number;
  /** How far the ink of `text` stops short of its width. */
  rightBearing(text: string): number;
}

let measurer: FontMeasurer | null = null;

export function setFontMeasurer(next: FontMeasurer | null): void {
  measurer = next;
  widthCache.clear();
  bearingCache.clear();
}

const widthCache = new Map<string, number>();
const bearingCache = new Map<string, number>();

/** Width of `text` in em, chord symbols drawn from Petaluma Text when `chord`. Null without a measurer. */
export function measureText(text: string, chord: boolean): number | null {
  if (text === '') return 0;
  if (!measurer) return null;
  const key = (chord ? 'C' : 'T') + text;
  const known = widthCache.get(key);
  if (known !== undefined) return known;
  const m = measurer;
  const value = textRuns(text, chord).reduce(
    (total, run) => total + (run.symbol ? m.symbolWidth(run.symbol.glyph) * run.symbol.scale : m.width(run.text)),
    0,
  );
  if (widthCache.size > 4096) widthCache.clear();
  widthCache.set(key, value);
  return value;
}

/** How far a chord string's ink stops short of its width, in em (0 when it ends in a symbol, or unmeasured). */
export function rightBearing(text: string): number {
  if (text === '' || !measurer) return 0;
  const runs = textRuns(text, true);
  if (runs[runs.length - 1]!.symbol) return 0;
  const known = bearingCache.get(text);
  if (known !== undefined) return known;
  const value = measurer.rightBearing(text);
  bearingCache.set(text, value);
  return value;
}

// MARK: - Metrics

/** A bar with its chords on one line. */
export const STAFF_EM = 2;
/** Space each blank line in the text adds to the row gap. */
export const BLANK_LINE_EM = 0.8;
export const RAISED_RISE = 0.35;

export interface SheetMetrics {
  tuning: SheetTuning;
  density: SheetDensity;
  rowGap: SheetRowGap;
  capHeight: number;
  /** A busy row's chord size as a share of the usual. */
  chordScale: number;
}

export function makeMetrics(density: SheetDensity = 'normal', rowGap: SheetRowGap = 'medium', tuning: SheetTuning = TUNING): SheetMetrics {
  return { tuning, density, rowGap, capHeight: FONT.capHeight, chordScale: 1 };
}

export function scaledMetrics(m: SheetMetrics, scale: number): SheetMetrics {
  return { ...m, chordScale: scale };
}

/** The chord font's size: its capitals take `chordHeight` of the bar. */
export function chordEm(m: SheetMetrics): number {
  return ((m.tuning.chordHeight * STAFF_EM) / m.capHeight) * m.chordScale;
}

export function capEm(m: SheetMetrics): number {
  return m.tuning.chordHeight * STAFF_EM * m.chordScale;
}

export function metricsRowGapEm(m: SheetMetrics): number {
  return rowGapEm(m.rowGap);
}

export const LINE_GAP_EM = 0.5;

/** Room a row's chords may take below its bars, in em, before an ending bracket above the next row. */
export function descentEm(m: SheetMetrics): number {
  return 0.2 * chordEm(m);
}

/** How far below a chord's baseline a slash chord may reach, in chord em, when `gapEm` of empty space follows the bar's foot. */
export function slashDepthFor(m: SheetMetrics, gapEm: number): number {
  const full = scaledMetrics(m, 1);
  return Math.max(0, (STAFF_EM - capEm(full)) / 2 + gapEm - 0.1) / chordEm(full);
}

/** The depth below a row's last line: the chords' descent into the row gap. */
export function rowSlashDepth(m: SheetMetrics): number {
  return slashDepthFor(m, Math.min(metricsRowGapEm(m), descentEm(scaledMetrics(m, 1))));
}
