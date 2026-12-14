// The printed sheet laid out: pages of rows at one scale for the whole sheet, the page breaks and the shrink
// onto one page. A port of Holst's SheetPages.swift and SheetFit.swift. Sizes are in em of the sheet's text
// (12 pt at 100%) unless said otherwise; positions are in points.

import { ChordDisplay } from './display';
import { headerRow, type HeaderRow, type SheetHeaderText } from './header';
import {
  BASE_FONT_SIZE,
  BLANK_LINE_EM,
  LINE_GAP_EM,
  STAFF_EM,
  TUNING,
  descentEm,
  fontScale,
  makeMetrics,
  marginPoints,
  metricsRowGapEm,
  rowSlashDepth,
  slashDepthFor,
  type SheetMetrics,
  type SheetTuning,
} from './metrics';
import {
  ItemMeasure,
  MIN_FIT_PERCENT,
  barFit,
  barWidths,
  columnSigns,
  insets,
  isPacked,
  ownLineReach,
  sheetRows,
  type BarFit,
  type BarInsets,
  type Reach,
  type SheetRow,
} from './layout';
import type { Bar, RowNote, SheetSong } from './sheet';
import { fitPercent, type SheetDensity, type SheetOrientation, type SheetStyle } from './style';

// MARK: - Paper

export type PaperSize = 'a4' | 'letter';

export function paperPoints(paper: PaperSize): { width: number; height: number } {
  return paper === 'a4' ? { width: 595.28, height: 841.89 } : { width: 612, height: 792 };
}

/** The page a sheet prints on: paper, orientation and margins. */
export class PageFormat {
  readonly margin: number;

  constructor(
    readonly paper: PaperSize,
    readonly orientation: SheetOrientation = 'portrait',
    readonly layout: SheetDensity = 'normal',
    tuning: SheetTuning = TUNING,
  ) {
    this.margin = marginPoints(layout, tuning);
  }

  get size(): { width: number; height: number } {
    const p = paperPoints(this.paper);
    return this.orientation === 'portrait' ? p : { width: p.height, height: p.width };
  }

  get printWidth(): number {
    return this.size.width - 2 * this.margin;
  }

  get printHeight(): number {
    return this.size.height - 2 * this.margin;
  }
}

// MARK: - Fit

/** A block that a page break never splits (the header, a row), in points from the top of the sheet. */
export interface SheetBlock {
  top: number;
  bottom: number;
  /** Keep on the same page as the next block (the title stays with the first row). */
  keepWithNext?: boolean;
  /** The first block of a section: pages preferably break before it. */
  startsSection?: boolean;
  /** In a named section: a page that starts inside it repeats its label ("Verse (cont.)"). */
  labelled?: boolean;
}

export interface PageBreak {
  block: number;
  continued: boolean;
}

/**
 * Breaks blocks into pages: only between blocks, the title with the first row, preferring a break before a
 * section when the page is at least half full; a page that starts inside a named section repeats its label.
 */
export function paginate(blocks: SheetBlock[], pageHeight: number, continuedLabelHeight = 0): { pages: number; breaks: PageBreak[] } {
  let pages = 1;
  const breaks: PageBreak[] = [];
  let pageStart = 0;
  let pageTop = blocks[0]?.top ?? 0;
  let used = 0;
  let sectionStart = 0;
  let i = 0;
  while (i < blocks.length) {
    let last = i;
    while (blocks[last]!.keepWithNext && last + 1 < blocks.length) last++;
    for (let j = i; j <= last; j++) if (blocks[j]!.startsSection) sectionStart = j;
    const bottom = blocks[last]!.bottom;
    if (i > pageStart && bottom - pageTop + used > pageHeight) {
      let next = i;
      const keptBefore = sectionStart > 0 && !!blocks[sectionStart - 1]!.keepWithNext;
      if (sectionStart > pageStart && sectionStart < i && !keptBefore && blocks[sectionStart]!.top - pageTop + used >= pageHeight / 2) {
        next = sectionStart;
      }
      const continued = !blocks[next]!.startsSection && !!blocks[next]!.labelled;
      breaks.push({ block: next, continued });
      pages++;
      pageStart = next;
      pageTop = blocks[next]!.top;
      used = continued ? continuedLabelHeight : 0;
      if (next < i) {
        i = next;
        continue;
      }
    }
    i = last + 1;
  }
  return { pages, breaks };
}

export interface SheetLength {
  pages: number;
  scale: number;
  shrunk: boolean;
}

/** The scale the sheet is drawn at: 100%, unless down to `shrinkPercent` of that puts it on one page. */
export function findFitScale(pagesAt: (scale: number) => number, largestPercent = 100, shrinkPercent = 85): SheetLength {
  const natural = Math.max(MIN_FIT_PERCENT, Math.min(100, largestPercent));
  const pages = pagesAt(natural / 100);
  const smallest = Math.max(MIN_FIT_PERCENT, Math.ceil((natural * shrinkPercent) / 100 - 1e-9));
  if (!(pages > 1 && smallest < natural && pagesAt(smallest / 100) === 1)) return { pages, scale: natural / 100, shrunk: false };
  let fitting = smallest;
  let tooBig = natural;
  while (tooBig - fitting > 1) {
    const mid = Math.floor((fitting + tooBig) / 2);
    if (pagesAt(mid / 100) <= 1) fitting = mid;
    else tooBig = mid;
  }
  return { pages: 1, scale: fitting / 100, shrunk: true };
}

const pagesText = (pages: number) => (pages === 1 ? '1 page' : `${pages} pages`);

/** "Prints on 1 page", "About 3 pages at 85%", "Shrunk to 1 page at 90%". */
export function lengthText(length: SheetLength): string {
  const percent = `${Math.round(length.scale * 100)}%`;
  if (length.shrunk) return `Shrunk to 1 page at ${percent}`;
  const at = length.scale === 1 ? '' : ` at ${percent}`;
  return (length.pages === 1 ? 'Prints on 1 page' : `About ${pagesText(length.pages)}`) + at;
}

// MARK: - The layout

export interface LayoutLine {
  bars: Bar[];
  /** Bar numbers in the song, from 1. */
  numbers: number[];
  widthsEm: number[];
  barFits: BarFit[];
  insetsEm: BarInsets[];
  hasNotes: boolean;
  /** Lines the longest bar note wraps onto. */
  noteLines: number;
  /** Gap above this line inside its row, in sheet em. */
  topGapEm: number;
}

export interface LayoutRow {
  sectionLabel: string | null;
  lines: LayoutLine[];
  notes: RowNote[];
  noteLines: number[];
  startsSection: boolean;
  sectionName: string | null;
  /** Top of the row's block on the continuous sheet, and its height (both in points). */
  top: number;
  height: number;
}

export interface PlacedRow {
  row: LayoutRow;
  /** Top on the page's content area, in points. */
  y: number;
  /** The page repeats the section label above this row. */
  continuedLabel: string | null;
}

export interface LayoutPage {
  index: number;
  count: number;
  showsHeader: boolean;
  showsNumber: boolean;
  rows: PlacedRow[];
}

export interface SheetLayoutResult {
  pages: LayoutPage[];
  scale: number;
  format: PageFormat;
  length: string;
  metrics: SheetMetrics;
  headerRow: HeaderRow | null;
  measure: ItemMeasure;
}

export const resultEm = (r: SheetLayoutResult) => BASE_FONT_SIZE * r.scale;

const LABEL_AIR_EM = 0.2;
/** A section label: its box's height, its text's size, and the room either side of the text. */
export const LABEL_BOX_EM = 0.78 * 1.25 + 2 * 0.12 * 0.78;
export const LABEL_SIZE_EM = 0.95;
export const LABEL_PADDING_EM = 0.25;
export const LABEL_EM = LABEL_BOX_EM + LABEL_AIR_EM;
const ITEM_CLEARANCE_EM = 0.1;
/** Height of an ending bracket above the staff, in em. */
export const ENDING_HEIGHT_EM = 0.78;
const ENDING_LABEL_CLEARANCE_EM = Math.max(0, ENDING_HEIGHT_EM + 0.05 - LABEL_AIR_EM);
/** Room the page number takes at the foot of the page's content area, and its size, in points. */
export const FOOTER_HEIGHT = 18;
export const PAGE_NUMBER_SIZE = 8.5;

export const ROW_NOTE_SIZE_EM = 0.9;
export const ROW_NOTE_GAP_EM = 0.3;
export const ROW_NOTE_LINE_EM = 0.9 * 1.35;
export const BAR_NOTE_SIZE_EM = 0.8;
export const BAR_NOTES_GAP_EM = 0.1;
export const BAR_NOTE_LINE_EM = 0.8 * 1.25;

/** Whether a line's ending bracket or repeat count would reach under a section label's box. */
function endingMeetsLabel(bars: Bar[], widthsEm: number[], label: string, text: ItemMeasure): boolean {
  const box = text.noteWidth(label) * LABEL_SIZE_EM * 1.15 + 2 * LABEL_PADDING_EM + 0.2;
  const sum = (n: number) => widthsEm.slice(0, n).reduce((a, b) => a + b, 0);
  const endingIndex = bars.findIndex((b) => b.ending !== null);
  const countIndex = bars.findIndex((b) => b.repeatTimes !== null);
  const ending = endingIndex < 0 ? Infinity : sum(endingIndex);
  const count = countIndex < 0 ? Infinity : sum(countIndex + 1) - 0.5;
  return Math.min(ending, count) < box;
}

const hasAboveStaff = (bars: Bar[]) => bars.some((b) => b.ending !== null || b.repeatTimes !== null);

export function headerEm(header: SheetHeaderText, widthEm: number, metrics: SheetMetrics): number {
  const row = headerRow(header, widthEm, metrics.tuning);
  return row ? row.heightEm + metrics.tuning.headerGapEm : 0;
}

export function showsPageNumbers(on: boolean, pages: number): boolean {
  return on && pages >= 2;
}

export function lineHeightEm(hasNotes: boolean, noteLines: number): number {
  return STAFF_EM + (hasNotes ? BAR_NOTES_GAP_EM + noteLines * BAR_NOTE_LINE_EM : 0);
}

/** Lines a text wraps onto in a width (both in sheet em), from the estimated widths. */
export function wrappedLines(text: string, sizeEm: number, widthEm: number, measure: ItemMeasure): number {
  return Math.max(1, Math.ceil((measure.noteWidth(text) * sizeEm * 1.05) / Math.max(1, widthEm)));
}

export function barNoteLines(bar: Bar, columnEm: number, measure: ItemMeasure): number {
  if (bar.notes.length === 0) return 1;
  return wrappedLines(bar.notes.join(' · '), BAR_NOTE_SIZE_EM, columnEm - 1, measure);
}

/**
 * Lays the sheet out. `display` is what each chord shows (transposed or as Roman numerals), so bars are
 * measured as they are drawn. The scale is the style's font size, smaller to put a sheet that just misses
 * one page on it.
 */
export function layoutSheet(
  song: SheetSong,
  header: SheetHeaderText,
  style: SheetStyle,
  paper: PaperSize,
  display: ChordDisplay = new ChordDisplay(),
  tuning: SheetTuning = TUNING,
): SheetLayoutResult {
  const metrics = makeMetrics(style.layout, style.rowGap, tuning);
  const measure = new ItemMeasure(display, metrics);
  const format = new PageFormat(paper, style.orientation, style.layout, tuning);
  const scaleOfFont = fontScale(style.fontSize, tuning);
  const fit = findFitScale(
    (scale) => paginated(song, header, style, format, scale * scaleOfFont, measure, metrics).length,
    100,
    fitPercent(style.fitToOnePage),
  );
  const scale = fit.scale * scaleOfFont;
  const pages = paginated(song, header, style, format, scale, measure, metrics);
  const em = BASE_FONT_SIZE * scale;
  return {
    pages,
    scale,
    format,
    length: lengthText(fit),
    metrics,
    headerRow: headerRow(header, format.printWidth / em, tuning),
    measure,
  };
}

interface LaidRows {
  header: number;
  rows: LayoutRow[];
}

/** The rows of the whole sheet with their blocks, at a scale. A block taller than a page is split. */
function laidRows(
  song: SheetSong,
  header: SheetHeaderText,
  width: number,
  scale: number,
  pageHeight: number,
  text: ItemMeasure,
  metrics: SheetMetrics,
): LaidRows {
  const em = BASE_FONT_SIZE * scale;
  const headerHeight = headerEm(header, width / em, metrics) * em;
  const widthEm = width / em;
  // The tallest block that is placed alone on a page: it leaves room for the footer, a repeated label and the header.
  const limit = Math.max(pageHeight / 3, pageHeight - FOOTER_HEIGHT - LABEL_EM * em - headerHeight);
  const noteHeight = (lines: number) => (ROW_NOTE_GAP_EM + lines * ROW_NOTE_LINE_EM) * em;
  const rowGap = metricsRowGapEm(metrics);
  const lineGap = LINE_GAP_EM;

  let y = headerHeight;
  const signs = columnSigns(song.sections.flatMap((s) => sheetRows(s.rows).flatMap((r) => r.lines)));
  const result: LayoutRow[] = [];
  let number = 0;
  let prevDescentEm = 0;
  let prevBelowEm = 0;
  for (const section of song.sections) {
    let drawn: SheetRow[] = sheetRows(section.rows);
    if (drawn.length === 0 && section.name !== null) {
      drawn = [{ bars: [], lines: [], notes: [], blankLinesBefore: 0, line: section.line ?? 0 }];
    }
    drawn.forEach((row, r) => {
      const label = r === 0 ? section.name : null;
      const firstHasAbove = row.lines[0] ? hasAboveStaff(row.lines[0]) : false;
      const lines: LayoutLine[] = [];
      const lineHeights: number[] = [];
      row.lines.forEach((bars, l) => {
        const numbers = bars.map(() => ++number);
        const widths = barWidths(bars, widthEm);
        // Chords start just after their own bar's sign; the right side keeps the column's room.
        const own = ownLineReach(bars);
        const reach: Reach[] = bars.map((_, i) => ({ left: own[i]!.left, right: signs.reach(i, bars.length).right }));
        // How far a slash chord may reach below the bar: to a bar note, the next line or row note, or the next row.
        const last = l === row.lines.length - 1;
        const below = last
          ? row.notes.length === 0
            ? rowSlashDepth(metrics)
            : slashDepthFor(metrics, ROW_NOTE_GAP_EM)
          : slashDepthFor(metrics, lineGap);
        const fits = bars.map((bar, i) =>
          barFit(bar, widths[i]!, text, reach[i]!, bar.notes.length === 0 ? below : slashDepthFor(metrics, BAR_NOTES_GAP_EM)),
        );
        const barInsets = bars.map((bar, i) => insets(bar, reach[i]!, isPacked(fits[i]!)));
        const hasNotes = bars.some((b) => b.notes.length > 0);
        const noteLines = Math.max(1, ...bars.map((b, i) => barNoteLines(b, widths[i]!, text)));
        const above = hasAboveStaff(bars);
        let topGapEm: number;
        if (l === 0) {
          topGapEm = label !== null && endingMeetsLabel(bars, widths, label, text) ? ENDING_LABEL_CLEARANCE_EM : 0;
        } else {
          const prevLineDescent = lines[l - 1]!.hasNotes ? 0.15 : descentEm(metrics);
          topGapEm = above ? Math.max(lineGap, ENDING_HEIGHT_EM + prevLineDescent) : lineGap;
        }
        lineHeights.push(lineHeightEm(hasNotes, noteLines) * em);
        lines.push({ bars, numbers, widthsEm: widths, barFits: fits, insetsEm: barInsets, hasNotes, noteLines, topGapEm });
      });
      // The gap from the last staff to this one holds what hangs below that staff and what stands above this one.
      const labelAbove = label !== null ? LABEL_EM + (lines[0]?.topGapEm ?? 0) : 0;
      if (result.length > 0) {
        let gap = rowGap + (r === 0 ? metrics.tuning.sectionGapEm : row.blankLinesBefore * BLANK_LINE_EM);
        const above = label !== null ? labelAbove : firstHasAbove ? ENDING_HEIGHT_EM : 0;
        gap = Math.max(gap, Math.max(prevBelowEm, prevDescentEm) + ITEM_CLEARANCE_EM + above);
        y += (gap - prevBelowEm - labelAbove) * em;
      } else if (headerHeight > 0 && label === null && firstHasAbove) {
        y += Math.max(0, ENDING_HEIGHT_EM + 0.15 - metrics.tuning.headerGapEm) * em;
      }
      // The bars keep their first own-line note; each further note is a block of its own.
      const noteLines = row.notes.map((n) => wrappedLines(n.text, ROW_NOTE_SIZE_EM, widthEm, text));
      const labelHeight = label !== null ? LABEL_EM * em : 0;
      const firstNote = noteLines[0];
      const whole =
        labelHeight +
        lineHeights.reduce((a, b) => a + b, 0) +
        lines.reduce((a, l) => a + l.topGapEm * em, 0) +
        (firstNote !== undefined ? noteHeight(firstNote) : 0);
      let rest: [RowNote, number][] = row.notes.map((n, i) => [n, noteLines[i]!]);
      let notesHeight = 0;
      if (whole <= limit) {
        notesHeight = firstNote !== undefined ? noteHeight(firstNote) : 0;
        result.push({
          sectionLabel: label,
          lines,
          notes: row.notes.slice(0, 1),
          noteLines: noteLines.slice(0, 1),
          startsSection: r === 0,
          sectionName: section.name,
          top: y,
          height: whole,
        });
        y += whole;
        rest = rest.slice(Math.min(1, rest.length));
      } else {
        // Too tall for a page: one block per drawn line, the label with the first.
        if (lines.length === 0 && label !== null) {
          result.push({ sectionLabel: label, lines: [], notes: [], noteLines: [], startsSection: r === 0, sectionName: section.name, top: y, height: labelHeight });
          y += labelHeight;
        }
        lines.forEach((line, l) => {
          const placed = { ...line };
          if (l > 0) {
            y += line.topGapEm * em;
            placed.topGapEm = 0;
          }
          const height = (l === 0 ? labelHeight + placed.topGapEm * em : 0) + lineHeights[l]!;
          result.push({
            sectionLabel: l === 0 ? label : null,
            lines: [placed],
            notes: [],
            noteLines: [],
            startsSection: r === 0 && l === 0,
            sectionName: section.name,
            top: y,
            height,
          });
          y += height;
        });
      }
      for (const [note, count] of rest) {
        const pieces: [RowNote, number][] =
          noteHeight(count) <= limit
            ? [[note, count]]
            : noteBlocks(note, widthEm, text, Math.max(1, Math.floor((limit / em - ROW_NOTE_GAP_EM) / ROW_NOTE_LINE_EM / 2)));
        for (const [piece, pieceLines] of pieces) {
          result.push({ sectionLabel: null, lines: [], notes: [piece], noteLines: [pieceLines], startsSection: false, sectionName: section.name, top: y, height: noteHeight(pieceLines) });
          y += noteHeight(pieceLines);
          notesHeight += noteHeight(pieceLines);
        }
      }
      const lastLine = lines[lines.length - 1];
      const lastNotes = lastLine && lastLine.hasNotes ? BAR_NOTES_GAP_EM + lastLine.noteLines * BAR_NOTE_LINE_EM : 0;
      prevBelowEm = lastNotes + notesHeight / em;
      prevDescentEm = lines.length === 0 ? 0 : descentEm(metrics);
    });
  }
  return { header: headerHeight, rows: result };
}

/** A long note cut at the wrapped lines and grouped into blocks of at most `maxLines`. */
function noteBlocks(note: RowNote, widthEm: number, text: ItemMeasure, maxLines: number): [RowNote, number][] {
  const width = (s: string) => text.noteWidth(s) * ROW_NOTE_SIZE_EM * 1.05;
  const room = Math.max(1, widthEm);
  const space = width(' ');
  const lines: string[] = [];
  let current = '';
  let used = 0;
  const flush = () => {
    if (current !== '') lines.push(current);
    current = '';
    used = 0;
  };
  for (const w of note.text.split(' ').filter((x) => x !== '')) {
    let word = Array.from(w);
    while (word.length > 0) {
      const ww = width(word.join(''));
      if (used > 0 && used + space + ww <= room) {
        current += ' ' + word.join('');
        used += space + ww;
        word = [];
      } else if (used === 0 && ww <= room) {
        current = word.join('');
        used = ww;
        word = [];
      } else if (used > 0) {
        flush();
      } else {
        // A word wider than a line breaks anywhere.
        let n = Math.max(1, Math.floor((word.length * room) / ww));
        while (n > 1 && width(word.slice(0, n).join('')) > room) n--;
        lines.push(word.slice(0, n).join(''));
        word = word.slice(n);
      }
    }
  }
  flush();
  const result: [RowNote, number][] = [];
  for (let start = 0; start < lines.length; start += maxLines) {
    const piece: RowNote = { text: lines.slice(start, start + maxLines).join(' '), fromTextLine: start === 0 && note.fromTextLine };
    result.push([piece, Math.max(1, wrappedLines(piece.text, ROW_NOTE_SIZE_EM, widthEm, text))]);
  }
  return result;
}

/** Whether a row starting a page would have its ending bracket reach the "(cont.)" label above it. */
function continuedLabelMeetsEnding(row: LayoutRow, text: ItemMeasure): boolean {
  const line = row.lines[0];
  if (!line || line.topGapEm !== 0) return false;
  return endingMeetsLabel(line.bars, line.widthsEm, `${row.sectionName ?? ''} (cont.)`, text);
}

function pageStarts(laid: LaidRows, scale: number, pageHeight: number, metrics: SheetMetrics, text: ItemMeasure): { row: number; continued: boolean }[] {
  const em = BASE_FONT_SIZE * scale;
  const blocks: SheetBlock[] = [];
  if (laid.header > 0) blocks.push({ top: 0, bottom: laid.header - metrics.tuning.headerGapEm * em, keepWithNext: true });
  const firstRowBlock = blocks.length;
  for (const row of laid.rows) {
    // A label alone (its row has no bars) stays with the next block.
    blocks.push({
      top: row.top,
      bottom: row.top + row.height,
      keepWithNext: row.sectionLabel !== null && row.lines.length === 0,
      startsSection: row.startsSection,
      labelled: row.sectionName !== null,
    });
  }
  const needsClearance = laid.rows.some((r) => !r.startsSection && continuedLabelMeetsEnding(r, text));
  const continuedEm = LABEL_EM + (needsClearance ? ENDING_LABEL_CLEARANCE_EM : 0);
  const pagination = paginate(blocks, pageHeight, continuedEm * em);
  return [
    { row: 0, continued: false },
    ...pagination.breaks.filter((b) => b.block >= firstRowBlock).map((b) => ({ row: b.block - firstRowBlock, continued: b.continued })),
  ];
}

/** The rows cut into pages. Numbered pages give up the footer's room; page numbers show only from two pages. */
function paginated(
  song: SheetSong,
  header: SheetHeaderText,
  style: SheetStyle,
  format: PageFormat,
  scale: number,
  text: ItemMeasure,
  metrics: SheetMetrics,
): LayoutPage[] {
  const em = BASE_FONT_SIZE * scale;
  const laid = laidRows(song, header, format.printWidth, scale, format.printHeight, text, metrics);
  let starts = pageStarts(laid, scale, format.printHeight, metrics, text);
  const numbered = showsPageNumbers(style.pageNumbers, starts.length);
  if (numbered) starts = pageStarts(laid, scale, format.printHeight - FOOTER_HEIGHT, metrics, text);
  return starts.map((start, p) => {
    const end = p + 1 < starts.length ? starts[p + 1]!.row : laid.rows.length;
    const rows = laid.rows.slice(start.row, end);
    const pageTop = p === 0 ? 0 : (rows[0]?.top ?? 0);
    const firstHasEnding = rows[0] ? continuedLabelMeetsEnding(rows[0], text) : false;
    const continuedHeight = start.continued ? (LABEL_EM + (firstHasEnding ? ENDING_LABEL_CLEARANCE_EM : 0)) * em : 0;
    return {
      index: p,
      count: starts.length,
      showsHeader: p === 0 && laid.header > 0,
      showsNumber: numbered,
      rows: rows.map((row, i) => ({
        row,
        y: row.top - pageTop + continuedHeight,
        continuedLabel: i === 0 && start.continued && row.sectionName !== null ? `${row.sectionName} (cont.)` : null,
      })),
    };
  });
}
