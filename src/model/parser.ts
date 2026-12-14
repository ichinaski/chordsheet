// Parser for the Sheet syntax: text → song plus issues. A port of Holst's SheetParser.swift that keeps its
// results and messages. Issues never stop the parse: a token that can't be read stays in its bar as typed
// (an invalid item) and gets an issue.

import { chordFromReading, readChordSymbol } from './music';
import type {
  Bar,
  BarContent,
  BarEnd,
  BarItem,
  BarStart,
  RowNote,
  Section,
  SheetIssue,
  SheetIssueSeverity,
  SheetParseResult,
  SheetSong,
  SourceSpan,
  TimeSignature,
} from './sheet';
import { SECTION_WORDS, readAnyHeaderLine, textLines } from './text';

/** The warning for a line read as lyrics or text. */
export const LYRIC_LINE_MESSAGE = 'is shown as a note because it looks like lyrics';

export function parseSheet(text: string): SheetParseResult {
  return new Parse().run(text);
}

// MARK: - Tokens

type BarLineText = '|' | '||' | '|:' | ':|' | '|.';

interface BarLineToken {
  text: BarLineText;
  repeatTimes: number | null;
  span: SourceSpan;
}

type LineToken =
  | { type: 'barLine'; bar: BarLineToken }
  | { type: 'note'; text: string; span: SourceSpan }
  | { type: 'word'; text: string; span: SourceSpan };

type ContentToken =
  | { type: 'ending'; numbers: number[]; label: string; text: string; span: SourceSpan }
  | { type: 'time'; time: TimeSignature; text: string; span: SourceSpan }
  | { type: 'simile'; text: string; span: SourceSpan }
  /** `attached`: written onto a chord (`C///`), so it stays in that chord's bar on a line with no bar lines. */
  | { type: 'beat'; attached: boolean; span: SourceSpan }
  | { type: 'item'; item: BarItem }
  | { type: 'note'; text: string; span: SourceSpan };

const tokenSpan = (t: ContentToken): SourceSpan => (t.type === 'item' ? t.item.span : t.span);
const isInvalidToken = (t: ContentToken) => t.type === 'item' && t.item.kind.type === 'invalid';

const span = (line: number, index: number, length: number): SourceSpan => ({ line, column: index + 1, length });

const chars = (s: string) => Array.from(s);
const isWhitespace = (c: string) => /\s/u.test(c);
const trimEnd = (s: string) => s.replace(/\s+$/u, '');

// MARK: - Issues

class IssueList {
  issues: SheetIssue[] = [];

  add(severity: SheetIssueSeverity, s: SourceSpan, token: string, message: string, wholeLine = false): void {
    this.issues.push({ severity, line: s.line, column: s.column, token, message, wholeLine, count: 1 });
  }

  error(s: SourceSpan, token: string, message: string): void {
    this.add('error', s, token, message);
  }

  warning(s: SourceSpan, token: string, message: string): void {
    this.add('warning', s, token, message);
  }

  lineWarning(s: SourceSpan, token: string, message: string): void {
    this.add('warning', s, token, message, true);
  }

  addAll(other: IssueList): void {
    this.issues.push(...other.issues);
  }

  /** By line and column (stable), with identical messages on one line merged into the first. */
  sorted(): SheetIssue[] {
    const ordered = this.issues
      .map((issue, offset) => ({ issue, offset }))
      .sort((a, b) => a.issue.line - b.issue.line || a.issue.column - b.issue.column || a.offset - b.offset)
      .map((e) => e.issue);
    const merged: SheetIssue[] = [];
    const index = new Map<string, number>();
    for (const issue of ordered) {
      const key = `${issue.line}\u0000${issue.severity}\u0000${issue.message}`;
      const at = index.get(key);
      if (at !== undefined) merged[at]!.count += 1;
      else {
        index.set(key, merged.length);
        merged.push({ ...issue });
      }
    }
    return merged;
  }
}

// MARK: - Drafts

interface PendingEnding {
  numbers: number[];
  label: string;
  text: string;
  span: SourceSpan;
}

class BarDraft {
  bar: Bar;
  ending: PendingEnding | null = null;
  /** The `|:` before the bar, for the unclosed repeat error. */
  startToken: BarLineToken | null = null;
  /** The `:|` after the bar. */
  endToken: BarLineToken | null = null;

  constructor(firstSpan: SourceSpan) {
    this.bar = { start: 'single', end: 'single', repeatTimes: null, timeSignature: null, ending: null, content: { type: 'empty' }, notes: [], span: firstSpan };
  }
}

class RowBuilder {
  constructor(
    public drafts: BarDraft[],
    public notes: RowNote[],
    readonly blankLinesBefore: number,
    readonly line: number,
  ) {}
}

class SectionBuilder {
  rows: RowBuilder[] = [];
  constructor(
    readonly name: string | null,
    readonly line: number | null,
  ) {}
}

const TIME_SIGNATURE_UNITS = new Set([1, 2, 4, 8, 16, 32]);
const LOOKALIKE_BARS = new Set(['¦', '│', '｜']);
const TEXT_LINE_MIN_WORDS = 3;

const ENDING_RE = /^(?:[0-9]+\.[-–][0-9]+\.|(?:[0-9]+\.)+)$/;
const isEnding = (text: string) => ENDING_RE.test(text);

function endStrength(end: BarEnd): number {
  switch (end) {
    case 'single':
      return 0;
    case 'double':
      return 1;
    case 'final':
      return 2;
    case 'repeatEnd':
      return 3;
  }
}

// MARK: - The parse

class Parse {
  issues = new IssueList();
  song: SheetSong = { title: '', artist: '', sections: [] };
  sections: SectionBuilder[] = [];
  placed: { draft: BarDraft; row: RowBuilder }[] = [];
  section: SectionBuilder | null = null;
  inHeader = true;
  blankLines = 0;

  run(text: string): SheetParseResult {
    textLines(text).forEach((typed, index) => this.parseLine(typed, index + 1));
    this.markEndings();
    this.checkRepeats();
    this.checkSimiles();
    this.checkContinuations();
    this.finishSong();
    const sections: Section[] = this.sections.map((section) => ({
      name: section.name,
      rows: section.rows.map((row) => ({
        bars: row.drafts.map((d) => d.bar),
        notes: row.notes,
        blankLinesBefore: row.blankLinesBefore,
        line: row.line,
      })),
      line: section.line,
    }));
    return { song: { ...this.song, sections }, issues: this.issues.sorted() };
  }

  currentSection(): SectionBuilder {
    if (this.section) return this.section;
    const unnamed = new SectionBuilder(null, null);
    this.sections.push(unnamed);
    this.section = unnamed;
    return unnamed;
  }

  parseLine(typedLine: string, line: number): void {
    let raw = typedLine;
    let trimmed = raw.trim();
    if (trimmed === '') {
      this.blankLines += 1;
      return;
    }

    const header = readAnyHeaderLine(raw);
    if (header) {
      const cs = chars(raw);
      const colonIndex = cs.indexOf(':');
      const colon = colonIndex < 0 ? 0 : colonIndex;
      const label = cs.slice(0, colon + 1).join('').trim();
      const found = raw.indexOf(label);
      const at = found < 0 ? 0 : chars(raw.slice(0, found)).length;
      const labelLength = chars(label).length;
      if (!this.inHeader) this.issues.error(span(line, at, labelLength), label, `header line "${label}" should be at the top`);
      else if (header.type === 'unreadable') this.issues.error(span(line, at, labelLength), label, `can't read the value of "${label}"`);
      else if (header.type === 'title') this.song.title = header.value;
      else if (header.type === 'artist') this.song.artist = header.value;
      // `Notes:` and `Key:` lines go into fields; the sheet doesn't draw them.
      return;
    }
    this.inHeader = false;

    const sectionMatch = /^\[([^\]]*)\]\s*(.*)$/su.exec(trimmed);
    if (sectionMatch) {
      let name = sectionMatch[1]!.trim();
      const suffix = sectionMatch[2]!.trim();
      const labelSuffix = /^(?:\(.*\)|[x×][0-9]+|"[^"]*")$/su.test(suffix);
      if (labelSuffix) {
        const unquoted = suffix.startsWith('"') && suffix.endsWith('"') && chars(suffix).length >= 2 ? suffix.slice(1, -1) : suffix;
        name = (name + ' ' + unquoted).trim();
      }
      if (name === '') {
        const bracket = chars(raw).indexOf('[');
        this.issues.warning(span(line, bracket < 0 ? 0 : bracket, chars(trimmed).length), trimmed, 'section has no name');
      }
      const created = new SectionBuilder(name === '' ? null : name, line);
      this.sections.push(created);
      this.section = created;
      this.blankLines = 0;
      if (suffix === '' || labelSuffix) return;
      // `[Intro] C G Am F`: chords after the name are the section's first row.
      const cs = chars(raw);
      const close = cs.indexOf(']');
      const end = (close < 0 ? 0 : close) + 1;
      raw = ' '.repeat(end) + cs.slice(end).join('');
      trimmed = raw.trim();
    }

    // `Verse 1:`, `(Chorus)`, `CHORUS`, `Intro: C G Am F`: a section, with a hint.
    const sectionLike = this.readSectionLikeLine(raw);
    if (sectionLike) {
      const first = chars(raw).length - chars(raw.replace(/^\s+/u, '')).length;
      this.issues.lineWarning(
        span(line, first, chars(sectionLike.label).length),
        sectionLike.label,
        `is read as the section "${sectionLike.name}"; write [${sectionLike.name}] for a section`,
      );
      const created = new SectionBuilder(sectionLike.name, line);
      this.sections.push(created);
      this.section = created;
      this.blankLines = 0;
      if (sectionLike.rest === null) return;
      raw = sectionLike.rest;
      trimmed = raw.trim();
    }

    const target = this.currentSection();
    const blankLinesBefore = target.rows.length === 0 ? 0 : this.blankLines;
    this.blankLines = 0;
    const tokens = this.tokenizeLine(raw, line);

    // A line of notes only goes under the previous row of the section.
    const addNotes = (notes: RowNote[]) => {
      const previous = target.rows[target.rows.length - 1];
      if (previous) previous.notes.push(...notes);
      else if (notes.length > 0) target.rows.push(new RowBuilder([], notes, blankLinesBefore, line));
    };
    if (tokens.every((t) => t.type === 'note')) {
      addNotes(tokens.flatMap((t) => (t.type === 'note' && t.text !== '' ? [{ text: t.text, fromTextLine: false }] : [])));
      return;
    }

    let result: { drafts: BarDraft[]; notes: string[] };
    if (tokens.some((t) => t.type === 'barLine')) {
      result = this.barsWithBarLines(tokens);
    } else {
      const lineIssues = new IssueList();
      const classified = this.classifyTokens(tokens, lineIssues);
      if (this.isTextLine(tokens)) {
        const text = trimmed.replace(/\s+/gu, ' ');
        const first = chars(raw).length - chars(raw.replace(/^\s+/u, '')).length;
        this.issues.lineWarning(span(line, first, chars(trimmed).length), trimmed, LYRIC_LINE_MESSAGE);
        addNotes([{ text, fromTextLine: true }]);
        return;
      }
      this.issues.addAll(lineIssues);
      result = this.barsWithoutBarLines(classified);
    }
    if (result.drafts.length === 0 && result.notes.length === 0) return;
    const row = new RowBuilder(
      result.drafts,
      result.notes.map((text) => ({ text, fromTextLine: false })),
      blankLinesBefore,
      line,
    );
    target.rows.push(row);
    for (const draft of result.drafts) this.placed.push({ draft, row });
  }

  // MARK: Tokenizing

  /** Splits a line into bar lines, quoted notes and words. A repeat count right after `:|` belongs to it. */
  tokenizeLine(typed: string, line: number): LineToken[] {
    const cs = chars(this.withPlainBarLines(typed, line));
    const str = (from: number, to: number) => (from < to ? cs.slice(from, Math.min(to, cs.length)).join('') : '');
    const indexOf = (c: string, from: number) => {
      for (let k = from; k < cs.length; k++) if (cs[k] === c) return k;
      return -1;
    };
    const tokens: LineToken[] = [];
    let i = 0;
    while (i < cs.length) {
      const ch = cs[i]!;
      if (isWhitespace(ch)) {
        i++;
        continue;
      }
      if (ch === '"') {
        const close = indexOf('"', i + 1);
        if (close < 0) {
          // An unclosed note ends at the next bar line, so the bars after it are kept.
          const barLine = indexOf('|', i + 1);
          const end = barLine < 0 ? cs.length : barLine > 0 && cs[barLine - 1] === ':' ? barLine - 1 : barLine;
          const note = str(i + 1, end).trim();
          const token = trimEnd(str(i, end));
          const tokenLength = chars(token).length;
          this.issues.error(span(line, i, tokenLength), token, `note has no closing quote: "${note}`);
          tokens.push({ type: 'note', text: note, span: span(line, i, tokenLength) });
          i = end;
          continue;
        }
        tokens.push({ type: 'note', text: str(i + 1, close).trim(), span: span(line, i, close + 1 - i) });
        i = close + 1;
        continue;
      }
      if (ch === '|' || (ch === ':' && i + 1 < cs.length && cs[i + 1] === '|')) {
        const two = str(i, i + 2);
        const bar: BarLineText = ch === ':' ? ':|' : two === '||' || two === '|:' || two === '|.' ? two : '|';
        tokens.push({ type: 'barLine', bar: { text: bar, repeatTimes: null, span: span(line, i, bar.length) } });
        i += bar.length;
        continue;
      }
      let end = i;
      while (end < cs.length && !isWhitespace(cs[end]!) && cs[end] !== '"' && cs[end] !== '|' && !(cs[end] === ':' && end + 1 < cs.length && cs[end + 1] === '|')) {
        end++;
      }
      tokens.push({ type: 'word', text: str(i, end), span: span(line, i, end - i) });
      i = end;
    }

    // `:| x3`: the count belongs to the repeat sign.
    const merged: LineToken[] = [];
    for (const token of tokens) {
      const previous = merged[merged.length - 1];
      if (token.type === 'word' && previous?.type === 'barLine' && previous.bar.text === ':|' && previous.bar.repeatTimes === null) {
        const times = /^[xX×]([0-9]+)$/u.exec(token.text);
        if (times) {
          const n = Number(times[1]);
          if (n >= 2) previous.bar.repeatTimes = n;
          else this.issues.error(token.span, token.text, `repeat count "${token.text}" should be x2 or more`);
          continue;
        }
      }
      merged.push(token);
    }
    return merged;
  }

  /** The line with lookalike bar lines outside quotes made `|` (one warning per character and line). */
  withPlainBarLines(text: string, line: number): string {
    let out = '';
    let quoted = false;
    const warned = new Set<string>();
    chars(text).forEach((ch, i) => {
      if (ch === '"') quoted = !quoted;
      if (quoted || !LOOKALIKE_BARS.has(ch)) {
        out += ch;
        return;
      }
      if (!warned.has(ch)) {
        warned.add(ch);
        this.issues.warning(span(line, i, 1), ch, `"${ch}" is read as the bar line "|"`);
      }
      out += '|';
    });
    return out;
  }

  // MARK: Classifying

  invalid(text: string, s: SourceSpan): ContentToken {
    return { type: 'item', item: { kind: { type: 'invalid' }, text, beats: 1, span: s } };
  }

  readEnding(text: string): { ok: true; numbers: number[]; label: string } | { ok: false; message: string } {
    const range = /^([0-9]+)\.[-–]([0-9]+)\.$/.exec(text);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from < 1) return { ok: false, message: `ending "${text}" should be numbered from 1` };
      if (to <= from) return { ok: false, message: `ending "${text}" should go from a lower number to a higher one` };
      const numbers = Array.from({ length: to - from + 1 }, (_, k) => from + k);
      return { ok: true, numbers, label: `${from}.–${to}.` };
    }
    const numbers = text
      .split('.')
      .filter((p) => p !== '')
      .map((p) => Number(p))
      .filter((n) => Number.isInteger(n));
    if (numbers.some((n) => n < 1)) return { ok: false, message: `ending "${text}" should be numbered from 1` };
    for (let k = 1; k < numbers.length; k++) {
      if (numbers[k]! <= numbers[k - 1]!) return { ok: false, message: `ending "${text}" should list its numbers in order` };
    }
    return { ok: true, numbers, label: numbers.map((n) => `${n}.`).join(', ') };
  }

  /** Classifies a word: ending, time signature, %, beat slashes, N.C., chord, or an invalid token. */
  classifyWord(text: string, s: SourceSpan, issues: IssueList): ContentToken[] {
    const isTimeSignature = /^[0-9]+\/[0-9]+$/.test(text);
    const attached = isTimeSignature ? null : /^(.*[^/])(\/+)$/su.exec(text);
    if (attached) {
      // `C///`: shorthand for `C / / /`.
      const chordText = attached[1]!;
      const chordLength = chars(chordText).length;
      const chordTokens = this.classifyWord(chordText, { line: s.line, column: s.column, length: chordLength }, issues);
      const beats: ContentToken[] = Array.from({ length: attached[2]!.length }, (_, k) => ({
        type: 'beat' as const,
        attached: true,
        span: { line: s.line, column: s.column + chordLength + k, length: 1 },
      }));
      return [...chordTokens, ...beats];
    }
    if (!isEnding(text)) {
      const prefixed = /^([0-9]+\.[-–][0-9]+\.|(?:[0-9]+\.)+)(.+)$/su.exec(text);
      if (prefixed) {
        // `1.Gm`: an ending stuck to its first chord.
        const numberText = prefixed[1]!;
        const rest = prefixed[2]!;
        const numberLength = chars(numberText).length;
        return [
          ...this.classifyWord(numberText, { line: s.line, column: s.column, length: numberLength }, issues),
          ...this.classifyWord(rest, { line: s.line, column: s.column + numberLength, length: s.length - numberLength }, issues),
        ];
      }
    }

    if (isEnding(text)) {
      const ending = this.readEnding(text);
      if (ending.ok) return [{ type: 'ending', numbers: ending.numbers, label: ending.label, text, span: s }];
      issues.error(s, text, ending.message);
      return [this.invalid(text, s)];
    }

    const time = /^([0-9]+)\/([0-9]+)$/.exec(text);
    if (time) {
      const upper = Number(time[1]);
      const lower = Number(time[2]);
      if (upper >= 1 && upper <= 32 && TIME_SIGNATURE_UNITS.has(lower)) {
        return [{ type: 'time', time: { text, upper, lower }, text, span: s }];
      }
      issues.error(s, text, `unknown time signature "${text}"`);
      return [this.invalid(text, s)];
    }

    if (text === '%') return [{ type: 'simile', text, span: s }];
    if (text !== '' && /^\/+$/.test(text)) {
      // `//` is `/ /`.
      return Array.from({ length: text.length }, (_, k) => ({ type: 'beat' as const, attached: false, span: { line: s.line, column: s.column + k, length: 1 } }));
    }
    if (/^N\.?C\.?$/i.test(text)) return [{ type: 'item', item: { kind: { type: 'noChord' }, text, beats: 1, span: s } }];
    if (/^[xX×][0-9]+$/u.test(text)) {
      // `C G Am F x2`: not a bar; the repeat needs its sign.
      issues.warning(s, text, `"${text}" is ignored: a repeat count goes right after ":|"`);
      return [];
    }
    const first = chars(text)[0];
    if (/^[-–—]+$/u.test(text)) {
      issues.error(s, text, `"${text}" isn't a bar line; use | between bars`);
    } else if (/^%%+$/.test(text)) {
      issues.error(s, text, `the two-bar repeat "${text}" isn't supported yet; write % % (a % in each bar)`);
    } else if (first !== undefined && 'ABCDEFG'.includes(first) && text.split('(').length > text.split(')').length) {
      issues.error(s, text, `chord "${text}" has no closing ")"`);
    } else if (text.startsWith('[')) {
      issues.error(s, text, `section "${text}" should be on its own line`);
    } else if (text === ':') {
      issues.error(s, text, 'stray ":" (repeat signs are "|:" and ":|")');
    } else {
      const reading = readChordSymbol(text);
      if (reading) {
        return [{ type: 'item', item: { kind: { type: 'chord', name: reading.name, chord: chordFromReading(reading) }, text, beats: 1, span: s } }];
      }
      issues.error(s, text, `unknown chord "${text}"`);
    }
    return [this.invalid(text, s)];
  }

  classifyTokens(tokens: LineToken[], issues: IssueList): ContentToken[] {
    return tokens.flatMap((token): ContentToken[] => {
      switch (token.type) {
        case 'note':
          return [{ type: 'note', text: token.text, span: token.span }];
        case 'word':
          return this.classifyWord(token.text, token.span, issues);
        case 'barLine':
          return [];
      }
    });
  }

  // MARK: Bars

  /** A lone `%` is a repeat of the previous bar; a `%` among chords is an error. */
  barContent(items: BarItem[], similes: boolean[]): BarContent {
    const only = items[0];
    if (!only) return { type: 'empty' };
    if (items.length === 1 && similes[0] && only.beats === 1) return { type: 'repeatPrevious', span: only.span };
    items.forEach((item, k) => {
      if (similes[k]) this.issues.error(item.span, item.text, '"%" should be alone in its bar');
    });
    return { type: 'items', items };
  }

  /** A bar from the tokens between two bar lines: ending and time signature first, then chords; notes anywhere. */
  barFromTokens(tokens: ContentToken[], firstSpan: SourceSpan): BarDraft {
    const draft = new BarDraft(firstSpan);
    const items: BarItem[] = [];
    const similes: boolean[] = [];
    for (const token of tokens) {
      switch (token.type) {
        case 'note':
          if (token.text !== '') draft.bar.notes.push(token.text);
          break;
        case 'ending':
          if (items.length > 0) {
            this.issues.error(token.span, token.text, `ending "${token.text}" should come before the first chord of the bar`);
            items.push({ kind: { type: 'invalid' }, text: token.text, beats: 1, span: token.span });
            similes.push(false);
          } else if (draft.ending) {
            this.issues.error(token.span, token.text, `bar has a second ending "${token.text}"`);
          } else {
            draft.ending = { numbers: token.numbers, label: token.label, text: token.text, span: token.span };
          }
          break;
        case 'time':
          if (items.length > 0) {
            this.issues.error(token.span, token.text, `time signature "${token.text}" should be at the start of the bar`);
            items.push({ kind: { type: 'invalid' }, text: token.text, beats: 1, span: token.span });
            similes.push(false);
          } else if (draft.bar.timeSignature) {
            this.issues.error(token.span, token.text, `bar has a second time signature "${token.text}"`);
          } else {
            draft.bar.timeSignature = token.time;
          }
          break;
        case 'beat':
          // Slashes at the start of a bar continue the previous chord.
          if (items.length === 0) {
            items.push({ kind: { type: 'continuation' }, text: '/', beats: 1, span: token.span });
            similes.push(false);
          } else {
            items[items.length - 1]!.beats += 1;
          }
          break;
        case 'simile':
          items.push({ kind: { type: 'invalid' }, text: token.text, beats: 1, span: token.span });
          similes.push(true);
          break;
        case 'item':
          items.push({ ...token.item });
          similes.push(false);
          break;
      }
    }
    draft.bar.content = this.barContent(items, similes);
    return draft;
  }

  /** A line with no bar lines: each chord (or %, N.C.) is one bar. Endings and time signatures go with the next bar. */
  barsWithoutBarLines(tokens: ContentToken[]): { drafts: BarDraft[]; notes: string[] } {
    // Beat slashes written onto a chord (`C///`) stay in that chord's bar.
    const groups: ContentToken[][] = [];
    for (const token of tokens) {
      if (token.type === 'beat' && token.attached && groups.length > 0) groups[groups.length - 1]!.push(token);
      else groups.push([token]);
    }
    const drafts: BarDraft[] = [];
    let prefix: ContentToken[] = [];
    let pendingNotes: string[] = [];
    for (const group of groups) {
      const token = group[0]!;
      switch (token.type) {
        case 'ending':
        case 'time':
          prefix.push(token);
          break;
        case 'note': {
          if (token.text === '') break;
          const current = drafts[drafts.length - 1];
          if (current) current.bar.notes.push(token.text);
          else pendingNotes.push(token.text);
          break;
        }
        default: {
          let content = group;
          if (token.type === 'beat') {
            this.issues.error(token.span, '/', 'beat slashes need bar lines around them: "| C / G |"');
            content = [this.invalid('/', token.span)];
          }
          const all = [...prefix, ...content];
          const draft = this.barFromTokens(all, tokenSpan(all[0]!));
          draft.bar.notes.push(...pendingNotes);
          drafts.push(draft);
          prefix = [];
          pendingNotes = [];
        }
      }
    }
    for (const token of prefix) {
      if (token.type === 'ending') this.issues.error(token.span, token.text, `ending "${token.text}" has no chord after it`);
      else if (token.type === 'time') this.issues.error(token.span, token.text, `time signature "${token.text}" has no chord after it`);
    }
    return { drafts, notes: pendingNotes };
  }

  /** Applies the bar lines between two bars (or at a row's ends). */
  applyBarLines(run: BarLineToken[], before: BarDraft | null, after: BarDraft | null): void {
    let end: BarEnd = 'single';
    let endToken: BarLineToken | null = null;
    let start: BarStart = 'single';
    let startToken: BarLineToken | null = null;
    for (const token of run) {
      if (token.text === '|:') {
        if (!after) this.issues.error(token.span, token.text, '"|:" should come before a bar');
        start = 'repeatStart';
        if (!startToken) startToken = token;
        continue;
      }
      if (!before && token.text !== '|') {
        if (token.text === '||') {
          if (start === 'single') start = 'double';
        } else {
          this.issues.error(token.span, token.text, `"${token.text}" should come after a bar`);
        }
        continue;
      }
      const kind: BarEnd = token.text === '||' ? 'double' : token.text === '|.' ? 'final' : token.text === ':|' ? 'repeatEnd' : 'single';
      if (endStrength(kind) >= endStrength(end)) {
        end = kind;
        endToken = token;
      }
    }
    if (before) {
      before.bar.end = end;
      if (end === 'repeatEnd') {
        before.bar.repeatTimes = endToken?.repeatTimes ?? null;
        before.endToken = endToken;
      }
    }
    if (after) {
      after.bar.start = start;
      after.startToken = startToken;
    }
  }

  /** Bars of a line with bar lines. Notes outside the bar lines go with the nearest bar. */
  barsWithBarLines(tokens: LineToken[]): { drafts: BarDraft[]; notes: string[] } {
    const segments: LineToken[][] = [[]];
    const barLines: BarLineToken[] = [];
    for (const token of tokens) {
      if (token.type === 'barLine') {
        barLines.push(token.bar);
        segments.push([]);
      } else {
        segments[segments.length - 1]!.push(token);
      }
    }
    const last = segments.length - 1;
    const bars: { draft: BarDraft; segment: number }[] = [];
    let leadingNotes: string[] = [];
    let trailingNotes: string[] = [];
    segments.forEach((segment, i) => {
      // Ignored tokens (a stray `x2`) leave nothing behind.
      const classified = this.classifyTokens(segment, this.issues);
      const notesOnly = classified.every((t) => t.type === 'note');
      const outside = i === 0 || i === last;
      if (outside && notesOnly) {
        const notes = classified.flatMap((t) => (t.type === 'note' && t.text !== '' ? [t.text] : []));
        if (i === 0) leadingNotes = notes;
        else trailingNotes = notes;
        return;
      }
      if (segment.length > 0 && classified.length === 0) return;
      // Two plain bar lines with nothing between them are an empty bar; other bar lines with nothing between them are one place.
      if (segment.length === 0 && !(barLines[i - 1]!.text === '|' && barLines[i]!.text === '|')) return;
      const first = segment[0];
      const firstSpan = first && first.type !== 'barLine' ? first.span : barLines[i - 1]!.span;
      bars.push({ draft: this.barFromTokens(classified, firstSpan), segment: i });
    });

    let previousSegment = 0;
    let previous: BarDraft | null = null;
    for (const { draft, segment } of bars) {
      this.applyBarLines(barLines.slice(previousSegment, segment), previous, draft);
      previous = draft;
      previousSegment = segment;
    }
    this.applyBarLines(barLines.slice(Math.min(previousSegment, barLines.length)), previous, null);

    const drafts = bars.map((b) => b.draft);
    let rowNotes: string[] = [];
    const firstDraft = drafts[0];
    const lastDraft = drafts[drafts.length - 1];
    if (firstDraft && lastDraft) {
      firstDraft.bar.notes.unshift(...leadingNotes);
      lastDraft.bar.notes.push(...trailingNotes);
    } else {
      rowNotes = [...leadingNotes, ...trailingNotes];
    }
    return { drafts, notes: rowNotes };
  }

  // MARK: Song-level rules

  /** Ending brackets: from the bar with the number over the next bars of its row, until a bar line other than a single one or the next ending. */
  markEndings(): void {
    const placed = this.placed;
    let g = 0;
    while (g < placed.length) {
      const { draft, row } = placed[g]!;
      const ending = draft.ending;
      if (!ending) {
        g++;
        continue;
      }
      let last = g;
      while (last + 1 < placed.length) {
        const current = placed[last]!;
        const next = placed[last + 1]!;
        if (next.row !== row || current.draft.bar.end !== 'single' || next.draft.bar.start !== 'single' || next.draft.ending) break;
        last++;
      }
      for (let k = g; k <= last; k++) {
        placed[k]!.draft.bar.ending = { numbers: ending.numbers, label: ending.label, isStart: k === g, isEnd: k === last };
      }
      const closesRepeat = placed[last]!.draft.bar.end === 'repeatEnd';
      const followsRepeat = g > 0 && placed[g - 1]!.draft.bar.end === 'repeatEnd';
      if (!closesRepeat && !followsRepeat) {
        this.issues.error(ending.span, ending.text, `ending "${ending.text}" is not in a repeat (end it with ":|", or put it after one)`);
      }
      g = last + 1;
    }
  }

  checkRepeats(): void {
    let open: BarLineToken | null = null;
    const unclosed = (token: BarLineToken) => this.issues.error(token.span, token.text, 'repeat "|:" is never closed with ":|"');
    for (const { draft } of this.placed) {
      if (draft.bar.start === 'repeatStart' && draft.startToken) {
        if (open) unclosed(open);
        open = draft.startToken;
      }
      if (draft.bar.end === 'repeatEnd' && draft.endToken) {
        if (open) open = null;
        else if (!draft.bar.ending) {
          this.issues.warning(draft.endToken.span, draft.endToken.text, '":|" has no "|:" before it, so it repeats from the start');
        }
      }
    }
    if (open) unclosed(open);
  }

  checkSimiles(): void {
    const first = this.placed[0]?.draft.bar.content;
    if (first?.type === 'repeatPrevious') this.issues.error(first.span, '%', '"%" has no bar before it to repeat');
  }

  /** Slashes at the start of a bar continue the previous chord, so there has to be one. */
  checkContinuations(): void {
    let chordBefore = false;
    for (const { draft } of this.placed) {
      if (draft.bar.content.type !== 'items') continue;
      for (const item of draft.bar.content.items) {
        if (item.kind.type === 'continuation' && !chordBefore) this.issues.error(item.span, item.text, '"/" has no chord before it');
        if (item.kind.type === 'chord' || item.kind.type === 'noChord') chordBefore = true;
      }
    }
  }

  /** The song's last bar gets a final bar line, unless it ends a repeat. */
  finishSong(): void {
    const last = this.placed[this.placed.length - 1]?.draft;
    if (last && last.bar.end !== 'repeatEnd') last.bar.end = 'final';
  }

  // MARK: Lines

  /** Lines of 3 or more words with no bar lines are text when most of their words aren't chords. */
  isTextLine(tokens: LineToken[]): boolean {
    const words = tokens.flatMap((t) => (t.type === 'word' ? [t] : []));
    if (words.length < TEXT_LINE_MIN_WORDS) return false;
    const scratch = new IssueList();
    const unreadable = words.filter((w) => this.classifyWord(w.text, w.span, scratch).some(isInvalidToken)).length;
    return unreadable * 2 > words.length;
  }

  /** A section name: has a section word, and no word of it reads as a chord (or %, N.C., an ending...). */
  isSectionName(name: string): boolean {
    const words = name.split(/\s+/u).filter((w) => w !== '');
    const hasSectionWord = words.some((w) => SECTION_WORDS.has(w.toLowerCase().replace(/[-'’]/gu, '')));
    if (!hasSectionWord) return false;
    const scratch = new IssueList();
    return words.every((w) => this.classifyWord(w, span(1, 0, chars(w).length), scratch).every(isInvalidToken));
  }

  /** A line written as a section the usual non-bracket ways: the name, the label as typed, and the rest of the line. */
  readSectionLikeLine(raw: string): { name: string; label: string; rest: string | null } | null {
    const colon = /^\s*([A-Za-z][A-Za-z0-9_'’-]*(?:[ \t]+[A-Za-z0-9_'’-]+){0,2}):(?!\|)(?=\s|$)/u.exec(raw);
    if (colon) {
      const name = colon[1]!.trim();
      if (!this.isSectionName(name)) return null;
      const cs = chars(raw);
      const end = chars(colon[0]).length;
      const rest = cs.slice(end).join('');
      return { name, label: cs.slice(0, end).join('').trim(), rest: rest.trim() === '' ? null : ' '.repeat(end) + rest };
    }
    const parens = /^\s*\(\s*([A-Za-z][A-Za-z0-9_'’-]*(?:[ \t]+[A-Za-z0-9_'’-]+){0,2})\s*\)\s*$/u.exec(raw)?.[1];
    const bare = /^\s*([A-Za-z][A-Za-z0-9_'’-]*(?:[ \t]+[A-Za-z0-9_'’-]+){0,2})\s*$/u.exec(raw)?.[1];
    const match = parens ?? bare;
    if (match === undefined || !this.isSectionName(match)) return null;
    return { name: match.trim(), label: raw.trim(), rest: null };
  }
}
