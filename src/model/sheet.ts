// The song model of the Sheet: what the parser builds from the text and the renderer draws. A port of
// Holst's SheetModel.swift.
//
// Song → sections → rows (one per text line) → bars. Bar lines are stored on the bars: each bar has the
// line on its left (`start`) and on its right (`end`). Between two bars of a row the previous bar's `end`
// and the next bar's `start` describe the same place: a renderer draws every `end`, and a `start` only on
// the first bar of a row or when it is a repeat start.

import type { Chord } from './music';

/** Where a token sits in the parsed text: 1-based line and column (in characters), length in characters. */
export interface SourceSpan {
  line: number;
  column: number;
  length: number;
}

/** Bar line on the left of a bar. `double` only at the start of a row (`|| C |`). */
export type BarStart = 'single' | 'double' | 'repeatStart';
/** Bar line on the right of a bar. The song's last bar is always `final`, unless it ends a repeat. */
export type BarEnd = 'single' | 'double' | 'final' | 'repeatEnd';

export type BarItemKind =
  | { type: 'chord'; name: string; chord: Chord }
  | { type: 'noChord' }
  | { type: 'continuation' }
  | { type: 'invalid' };

export interface BarItem {
  kind: BarItemKind;
  /** As typed. */
  text: string;
  /** 1 plus the beat slashes after it (`C / /` is 3); for a continuation, one per slash. */
  beats: number;
  span: SourceSpan;
}

export type BarContent =
  | { type: 'items'; items: BarItem[] }
  /** `%`: the previous bar again. */
  | { type: 'repeatPrevious'; span: SourceSpan }
  /** `| |`, or a bar with only a time signature, ending or notes. */
  | { type: 'empty' };

export interface TimeSignature {
  text: string;
  upper: number;
  lower: number;
}

/** Part of an ending bracket. The label shows on the `isStart` bar and the bracket closes on the `isEnd` bar. */
export interface EndingMark {
  numbers: number[];
  /** As drawn: "1.", "1., 2.", "1.–3.". */
  label: string;
  isStart: boolean;
  isEnd: boolean;
}

export interface Bar {
  start: BarStart;
  end: BarEnd;
  /** `:| x3`: times the repeat is played, or null (twice). */
  repeatTimes: number | null;
  timeSignature: TimeSignature | null;
  ending: EndingMark | null;
  content: BarContent;
  /** Quoted notes attached to this bar, without the quotes. */
  notes: string[];
  /** The bar's first token. */
  span: SourceSpan;
}

export function barItems(bar: Bar): BarItem[] {
  return bar.content.type === 'items' ? bar.content.items : [];
}

/** A note on its own line under a row. */
export interface RowNote {
  text: string;
  /** A line of lyrics or text (no quotes) that the parser shows as a note, with a warning. */
  fromTextLine: boolean;
}

export interface Row {
  /** Empty for a row of notes only. */
  bars: Bar[];
  notes: RowNote[];
  /** Blank lines typed before this row (0 for a section's first row). */
  blankLinesBefore: number;
  line: number;
}

export interface Section {
  /** `[Verse]` → "Verse"; null for rows before the first section header. */
  name: string | null;
  rows: Row[];
  line: number | null;
}

export interface SheetSong {
  title: string;
  artist: string;
  sections: Section[];
}

export type SheetIssueSeverity = 'error' | 'warning';

/** A problem with one token. Issues never stop the song from rendering. */
export interface SheetIssue {
  severity: SheetIssueSeverity;
  line: number;
  column: number;
  /** The token as typed. */
  token: string;
  message: string;
  /** The message is about the whole line ("Line 3 is shown as a note…"). */
  wholeLine: boolean;
  /** Identical messages on one line are merged into one issue: how many there were. */
  count: number;
}

/** `Line 4: unknown chord "Cmaj8"`, `Line 3 is shown as a note because it looks like lyrics`, `… (3 times)`. */
export function formatIssue(issue: SheetIssue): string {
  const text = issue.wholeLine ? `Line ${issue.line} ${issue.message}` : `Line ${issue.line}: ${issue.message}`;
  return issue.count > 1 ? `${text} (${issue.count} times)` : text;
}

export interface SheetParseResult {
  song: SheetSong;
  /** Sorted by line, then column. */
  issues: SheetIssue[];
}
