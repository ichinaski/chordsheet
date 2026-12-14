// One page of the sheet as SVG, exactly as it prints: black on white, the header on top, section names in
// small boxes above their first rows, and rows of equal-width bars. A port of Holst's SheetPainter. With
// `marks`, problems are marked for the screen (red for tokens that couldn't be read, amber for text lines
// shown as notes); they never print. Coordinates are in points.

import React from 'react';
import { busySizes, placeChord, type ChordGeometry } from '../model/display';
import { HEADER_LINE_RATIO, itemLines, type HeaderRow } from '../model/header';
import {
  PART_GAP_EM,
  THIN_EM,
  TIME_SIGNATURE_GAP_EM,
  TIME_SIGNATURE_LEAD_EM,
  hasInvalid,
  itemsBeats,
  partWidthEm,
  barLineBetween,
  showsStart,
  timeBeforeRepeatStart,
  type BarFit,
  type BarInsets,
  type BarLinePart,
  type BarLineSign,
} from '../model/layout';
import { FONT, STAFF_EM, chordEm, measureText, rightBearing, scaledMetrics, textRuns, type SheetMetrics } from '../model/metrics';
import {
  BAR_NOTES_GAP_EM,
  BAR_NOTE_SIZE_EM,
  ENDING_HEIGHT_EM,
  FOOTER_HEIGHT,
  LABEL_BOX_EM,
  LABEL_EM,
  LABEL_PADDING_EM,
  LABEL_SIZE_EM,
  PAGE_NUMBER_SIZE,
  ROW_NOTE_GAP_EM,
  ROW_NOTE_LINE_EM,
  ROW_NOTE_SIZE_EM,
  barNoteLines,
  lineHeightEm,
  resultEm,
  type LayoutLine,
  type LayoutPage,
  type PlacedRow,
  type SheetLayoutResult,
} from '../model/pages';
import { type Bar, type BarItem, type TimeSignature } from '../model/sheet';
import { SYSTEM_FONT, systemTextWidth } from './fonts';

export const ERROR_COLOR = 'rgb(214, 41, 41)';
export const WARNING_COLOR = 'rgb(217, 140, 0)';

/**
 * Where the baseline of centred text sits below the point it is centred on, in em of its size. Holst centres
 * SwiftUI text, whose box is the font's ascent and descent without the line gap.
 */
const CENTER_BASELINE = FONT.ascent - (FONT.ascent + FONT.descent) / 2;
const PAGE_NUMBER_BASELINE = FONT.ascent - (FONT.ascent + FONT.descent + FONT.lineGap) / 2;
/** The height of a line of wrapped text, in em of its size. */
const TEXT_LINE = FONT.ascent + FONT.descent + FONT.lineGap;

type Anchor = 'start' | 'middle' | 'end';

interface TextOptions {
  chord?: boolean;
  anchor?: Anchor;
  fill?: string;
  /** Draws the text twice a hair apart: the face has no bold. */
  fakeBold?: boolean;
}

/** Width of text in points at `size` points. */
function textWidth(text: string, size: number, chord: boolean): number {
  const measured = measureText(text, chord);
  return (measured ?? Array.from(text).length * 0.55) * size;
}

/** Splits text into lines that fit `width` points: at spaces, and anywhere inside a word wider than a line. */
function wrapText(text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  const fits = (s: string) => textWidth(s, size, false) <= width;
  for (const word of text.split(/ +/)) {
    if (word === '') continue;
    const candidate = current === '' ? word : `${current} ${word}`;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current !== '') lines.push(current);
    current = '';
    let rest = Array.from(word);
    while (rest.length > 0 && !fits(rest.join(''))) {
      let n = rest.length - 1;
      while (n > 1 && !fits(rest.slice(0, n).join(''))) n--;
      lines.push(rest.slice(0, Math.max(1, n)).join(''));
      rest = rest.slice(Math.max(1, n));
    }
    current = rest.join('');
  }
  if (current !== '') lines.push(current);
  return lines.length > 0 ? lines : [''];
}

class Painter {
  els: React.ReactNode[] = [];
  private n = 0;
  readonly em: number;
  readonly margin: number;
  readonly width: number;

  constructor(
    readonly layout: SheetLayoutResult,
    readonly marks: boolean,
    readonly id: string,
  ) {
    this.em = resultEm(layout);
    this.margin = layout.format.margin;
    this.width = layout.format.printWidth;
  }

  key(): string {
    return `k${this.n++}`;
  }

  get thin(): number {
    return Math.max(0.75, THIN_EM * this.em);
  }

  rect(x: number, y: number, w: number, h: number, fill = '#000'): void {
    this.els.push(<rect key={this.key()} x={x} y={y} width={Math.max(0, w)} height={Math.max(0, h)} fill={fill} />);
  }

  /** Text with its baseline at `y`; chord symbols (♭ ♯ Δ ° ø − +) come from Petaluma Text. */
  text(text: string, size: number, x: number, y: number, opts: TextOptions = {}, extra: { transform?: string; clip?: string } = {}): void {
    const runs = textRuns(text, opts.chord ?? false);
    let rise = 0;
    const children = runs.map((run, i) => {
      const nextRise = run.symbol ? run.symbol.rise * size : 0;
      const dy = rise - nextRise;
      rise = nextRise;
      return run.symbol ? (
        <tspan key={i} dy={dy || undefined} fontFamily={`"${FONT.symbolFamily}"`} fontSize={size * run.symbol.scale}>
          {run.symbol.glyph}
        </tspan>
      ) : (
        <tspan key={i} dy={dy || undefined}>
          {run.text}
        </tspan>
      );
    });
    const draw = (dx: number) => (
      <text
        key={this.key()}
        x={x + dx}
        y={y}
        fontSize={size}
        textAnchor={opts.anchor ?? 'start'}
        fill={opts.fill ?? '#000'}
        transform={extra.transform}
        clipPath={extra.clip ? `url(#${extra.clip})` : undefined}
        style={{ whiteSpace: 'pre' }}
      >
        {runs.length === 1 && !runs[0]!.symbol ? text : children}
      </text>
    );
    this.els.push(draw(0));
    if (opts.fakeBold) this.els.push(draw(0.03 * size));
  }

  clip(x: number, y: number, w: number, h: number): string {
    const id = `${this.id}-c${this.n++}`;
    this.els.push(
      <clipPath key={id} id={id}>
        <rect x={x} y={y} width={Math.max(0, w)} height={Math.max(0, h)} />
      </clipPath>,
    );
    return id;
  }

  drawPage(page: LayoutPage): void {
    if (page.showsHeader && this.layout.headerRow) this.drawHeader(this.layout.headerRow);
    for (const placed of page.rows) this.drawRow(placed, this.margin + placed.y);
    if (page.showsNumber) {
      const bottom = this.margin + this.layout.format.printHeight;
      // Measured against Holst's PDFs: its small page number sits as if centred on a box with the line gap.
      this.text(`${page.index + 1} / ${page.count}`, PAGE_NUMBER_SIZE, this.margin + this.width / 2, bottom - FOOTER_HEIGHT / 2 + 3 + PAGE_NUMBER_BASELINE * PAGE_NUMBER_SIZE, {
        anchor: 'middle',
        fill: 'rgb(102, 102, 102)',
      });
    }
  }

  /** The header's one row: artist at the left, title centred, notes at the right, on one baseline. */
  drawHeader(row: HeaderRow): void {
    const em = this.em;
    const largest = Math.max(...row.items.map((i) => i.sizeEm));
    const baseline = this.margin + (largest * HEADER_LINE_RATIO * em + FONT.capHeight * largest * em) / 2;
    for (const item of row.items) {
      itemLines(item).forEach((line, index) => {
        const size = item.sizeEm * em;
        const measured = textWidth(line, size, false);
        const room = Math.min(this.width, item.roomEm * em);
        const squeeze = measured > room ? room / measured : 1;
        const x = item.slot === 'artist' ? this.margin : item.slot === 'title' ? this.margin + this.width / 2 : this.margin + this.width;
        const anchor: Anchor = item.slot === 'artist' ? 'start' : item.slot === 'title' ? 'middle' : 'end';
        const y = baseline + index * item.sizeEm * HEADER_LINE_RATIO * em;
        this.text(
          line,
          size,
          0,
          0,
          { anchor, fill: item.slot === 'notes' ? 'rgb(64, 64, 64)' : '#000', fakeBold: item.bold && !FONT.hasBold },
          { transform: `translate(${x} ${y}) scale(${squeeze} 1)` },
        );
      });
    }
  }

  drawRow(placed: PlacedRow, top: number): void {
    const em = this.em;
    let y = top;
    if (placed.continuedLabel) this.drawLabel(placed.continuedLabel, this.margin, this.margin);
    if (placed.row.sectionLabel) {
      this.drawLabel(placed.row.sectionLabel, this.margin, y);
      y += LABEL_EM * em;
    }
    for (const line of placed.row.lines) {
      y += line.topGapEm * em;
      this.drawLine(line, y);
      y += lineHeightEm(line.hasNotes, line.noteLines) * em;
    }
    placed.row.notes.forEach((note, n) => {
      y += ROW_NOTE_GAP_EM * em;
      const count = placed.row.noteLines[n] ?? 1;
      const size = ROW_NOTE_SIZE_EM * em;
      // Long notes and lyrics wrap inside the page, never past the margin.
      const lines = wrapText(note.text, size, this.width);
      lines.forEach((line, k) => this.text(line, size, this.margin, y + FONT.ascent * size + k * TEXT_LINE * size));
      if (this.marks && note.fromTextLine) {
        const x = lines.length > 1 ? this.margin + this.width - 6 * em : this.margin + textWidth(lines[0]!, size, false) + 0.5 * em;
        this.drawTag('shown as note', x, y + 0.15 * em, WARNING_COLOR, '#000');
      }
      y += count * ROW_NOTE_LINE_EM * em;
    });
  }

  drawLabel(label: string, x: number, y: number): void {
    const em = this.em;
    const size = LABEL_SIZE_EM * em;
    const w = textWidth(label, size, false) + 2 * LABEL_PADDING_EM * em;
    const h = LABEL_BOX_EM * em;
    this.els.push(
      <rect
        key={this.key()}
        x={x}
        y={y}
        width={w}
        height={h}
        rx={0.25 * 0.78 * em}
        fill="none"
        stroke="#000"
        strokeWidth={Math.max(0.75, 0.09 * 0.78 * em)}
      />,
    );
    this.text(label, size, x + w / 2, y + h / 2 + CENTER_BASELINE * size, { anchor: 'middle' });
  }

  drawTag(label: string, x: number, y: number, color: string, textColor: string): void {
    const em = this.em;
    const size = 0.6 * em;
    const w = systemTextWidth(label, size) + 0.6 * em;
    const h = size * 1.2 + 0.1 * em;
    this.els.push(
      <g key={this.key()} className="screen-mark">
        <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={color} fillOpacity={0.85} />
        <text x={x + w / 2} y={y + h / 2 + 0.35 * size} fontSize={size} fontFamily={SYSTEM_FONT} fontWeight={600} textAnchor="middle" fill={textColor}>
          {label}
        </text>
      </g>,
    );
  }

  // MARK: Bars

  drawLine(line: LayoutLine, top: number): void {
    const em = this.em;
    const staffHeight = STAFF_EM * em;
    let x = this.margin;
    line.bars.forEach((bar, i) => {
      const columnWidth = line.widthsEm[i]! * em;
      const before = barLineBetween(i > 0 ? line.bars[i - 1]! : null, bar, i);
      if (before) this.drawSign(before, x, top, staffHeight);
      if (i === line.bars.length - 1) {
        const after = barLineBetween(bar, null, i + 1);
        if (after) this.drawSign(after, x + columnWidth, top, staffHeight);
      }
      const fit = line.barFits[i]!;
      const metrics = scaledMetrics(this.layout.metrics, fit.scale);
      this.drawBar(bar, i, { x, y: top, w: columnWidth, h: staffHeight }, line.insetsEm[i]!, fit, metrics);
      x += columnWidth;
    });
  }

  partWidth(part: BarLinePart): number {
    return part === 'thin' ? this.thin : partWidthEm(part) * this.em;
  }

  partsWidth(parts: BarLinePart[]): number {
    return parts.reduce((t, p) => t + this.partWidth(p), 0) + PART_GAP_EM * this.em * Math.max(0, parts.length - 1);
  }

  /** Draws a sign with its thick stroke (or its middle) on the grid line at `x`. */
  drawSign(sign: BarLineSign, x: number, top: number, height: number): void {
    const gap = PART_GAP_EM * this.em;
    let left: number;
    if (sign.anchor === null) left = this.partsWidth(sign.parts) / 2;
    else {
      left = this.partWidth(sign.parts[sign.anchor]!) / 2;
      for (let k = 0; k < sign.anchor; k++) left += this.partWidth(sign.parts[k]!) + gap;
    }
    this.drawParts(sign.parts, x - left, top, height);
  }

  drawParts(parts: BarLinePart[], x: number, top: number, height: number): void {
    const gap = PART_GAP_EM * this.em;
    let cursor = x;
    parts.forEach((part, k) => {
      if (k > 0) cursor += gap;
      if (part === 'dots') {
        const r = this.partWidth('dots') / 2;
        for (const dy of [-0.36 * this.em, 0.36 * this.em]) {
          this.els.push(<circle key={this.key()} cx={cursor + r} cy={top + height / 2 + dy} r={r} fill="#000" />);
        }
      } else {
        this.rect(cursor, top, this.partWidth(part), height);
      }
      cursor += this.partWidth(part);
    });
  }

  drawBar(bar: Bar, indexInLine: number, frame: { x: number; y: number; w: number; h: number }, ins: BarInsets, fit: BarFit, metrics: SheetMetrics): void {
    const em = this.em;
    const maxX = frame.x + frame.w;
    const midY = frame.y + frame.h / 2;
    const left = frame.x + ins.left * em;
    const right = maxX - ins.right * em;
    const tuning = metrics.tuning;

    // An ending's number and a repeat count: one size, and the same air to the bracket above or the bar below.
    const numberSize = tuning.numberSize * em;
    const numberGap = tuning.numberGapEm * em;
    const countText = bar.repeatTimes !== null ? `x${bar.repeatTimes}` : null;
    const countWidth = countText ? textWidth(countText, numberSize, true) : 0;
    if (bar.ending) {
      const height = ENDING_HEIGHT_EM * em;
      const top = frame.y - height;
      const x0 = frame.x + (bar.ending.isStart ? 0.15 * em : 0);
      const closes = bar.ending.isEnd && bar.end === 'repeatEnd';
      // A closing hook clears the repeat count centred over the sign.
      const x1 = maxX - (closes ? Math.max(0.5 * em, countWidth / 2 + 0.25 * em) : 0);
      const lineWidth = 0.65 * this.thin;
      this.rect(x0, top, x1 - x0, lineWidth);
      if (bar.ending.isStart) {
        this.rect(x0, top, lineWidth, height);
        this.text(bar.ending.label, numberSize, x0 + 0.25 * em, top + numberGap + metrics.capHeight * numberSize, { chord: true });
      }
      if (closes) this.rect(x1 - lineWidth, top, lineWidth, height);
    }
    // The repeat count sits centred over the closing sign.
    if (countText) this.text(countText, numberSize, maxX - countWidth / 2, frame.y - numberGap, { chord: true });

    // The time signature (bar lines are drawn by the line, except a `|:` after a time signature).
    if (showsStart(bar, indexInLine) && timeBeforeRepeatStart(bar) && bar.timeSignature) {
      let x = frame.x + TIME_SIGNATURE_LEAD_EM * em;
      x += this.drawTime(bar.timeSignature, x, midY);
      this.drawParts(['thick', 'thin', 'dots'], x, frame.y, frame.h);
    } else if (bar.timeSignature) {
      // Right-aligned to the gap before the chords.
      const w = this.timeWidth(bar.timeSignature);
      this.drawTime(bar.timeSignature, left - TIME_SIGNATURE_GAP_EM * em - w, midY);
    }

    // Contents: always one line; a crowded bar packs its whitespace and lowers only its own font size.
    if (bar.content.type === 'repeatPrevious') {
      this.drawSimile((left + right) / 2, midY);
    } else if (bar.content.type === 'items') {
      const capital = metrics.capHeight * chordEm(metrics) * em;
      this.drawChordLine(bar.content.items, left, right, midY + capital / 2, frame, fit, metrics);
    }
    if (this.marks && hasInvalid(bar)) {
      const size = 0.55 * em;
      const tw = systemTextWidth('invalid', size);
      const h = size * 1.2;
      const w = tw + 0.7 * em;
      const x = maxX - 0.4 * em - countWidth / 2 - w;
      const y = frame.y - h * 0.7;
      this.els.push(
        <g key={this.key()} className="screen-mark">
          <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={ERROR_COLOR} />
          <text x={x + w / 2} y={y + h / 2 + 0.35 * size} fontSize={size} fontFamily={SYSTEM_FONT} fontWeight={600} textAnchor="middle" fill="#fff">
            invalid
          </text>
        </g>,
      );
    }
    if (bar.notes.length > 0) {
      const size = BAR_NOTE_SIZE_EM * em;
      const count = barNoteLines(bar, frame.w / em, this.layout.measure);
      const lines = wrapText(bar.notes.join(' · '), size, Math.max(1, frame.w - em));
      const top = frame.y + frame.h + BAR_NOTES_GAP_EM * em;
      lines.slice(0, Math.max(count, lines.length)).forEach((line, k) => this.text(line, size, frame.x + 0.5 * em, top + FONT.ascent * size + k * TEXT_LINE * size));
    }
  }

  timeWidth(time: TimeSignature): number {
    const size = 1.05 * this.em;
    return Math.max(textWidth(String(time.upper), size, true), textWidth(String(time.lower), size, true));
  }

  /** Stacked numerals from `x`; returns the width taken, with the gap after them. */
  drawTime(time: TimeSignature, x: number, midY: number): number {
    const size = 1.05 * this.em;
    const w = this.timeWidth(time);
    const step = 1.05 * 0.95 * this.em;
    this.text(String(time.upper), size, x + w / 2, midY - step / 2 + CENTER_BASELINE * size, { anchor: 'middle', chord: true });
    this.text(String(time.lower), size, x + w / 2, midY + step / 2 + CENTER_BASELINE * size, { anchor: 'middle', chord: true });
    return w + TIME_SIGNATURE_GAP_EM * this.em;
  }

  drawSimile(cx: number, cy: number): void {
    const size = 1.1 * this.em * 1.3;
    const scale = size / 20;
    const point = (x: number, y: number) => [cx + (x - 10) * scale, cy + (y - 10) * scale] as const;
    for (const [x, y] of [
      [5.2, 5.6],
      [14.8, 14.4],
    ] as const) {
      const [px, py] = point(x, y);
      this.els.push(<circle key={this.key()} cx={px} cy={py} r={2.3 * scale} fill="#000" />);
    }
    const [x1, y1] = point(16.6, 2.6);
    const [x2, y2] = point(3.4, 17.4);
    this.els.push(<line key={this.key()} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#000" strokeWidth={2.4 * scale} strokeLinecap="round" />);
  }

  /** A chord's parts as placed (SheetChordGeometry), in points from its left edge and baseline. */
  chordGeometry(item: BarItem, metrics: SheetMetrics, fit: BarFit): ChordGeometry {
    const tuning = metrics.tuning;
    const sizes = busySizes({ accidental: 1, raised: tuning.raisedSize, slashChord: tuning.slashChordSize }, fit.busy, tuning.busyPartFloor);
    const depth = fit.slashDepth ?? this.layout.measure.slashDepth;
    return placeChord(this.layout.measure.parts(item), sizes, tuning, metrics.capHeight, depth, rightBearing, (t) => measureText(t, true) ?? this.layout.measure.chordWidth(t));
  }

  /** Chords on one line: each at its beat, packed inward when a bar is crowded so nothing crosses the bar line. */
  drawChordLine(items: BarItem[], left: number, right: number, baseline: number, frame: { x: number; y: number; w: number; h: number }, fit: BarFit, metrics: SheetMetrics): void {
    const em = this.em;
    const totalBeats = Math.max(1, itemsBeats(items));
    const available = Math.max(1, right - left);
    const unit = chordEm(metrics) * em;
    const reach = unit;
    const itemGap = fit.gapEm * reach;
    const slashGap = Math.min(0.3, fit.gapEm) * reach;
    const slashWidth = textWidth('/', unit, true);
    const resolved = items.map((item) => {
      const continuation = item.kind.type === 'continuation';
      const slashes = Math.max(0, continuation ? item.beats : item.beats - 1);
      if (continuation) return { geometry: null, width: 0, slashes };
      const geometry = this.chordGeometry(item, metrics, fit);
      return { geometry, width: geometry.width * unit, slashes };
    });
    // Minimum room each item and everything after it needs, so late wide chords slide left instead of clipping.
    const suffix = new Array<number>(items.length).fill(0);
    let tail = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      const e = resolved[i]!;
      tail += e.width + (e.geometry && e.slashes > 0 ? itemGap : 0) + e.slashes * slashWidth + Math.max(0, e.slashes - 1) * slashGap;
      suffix[i] = tail;
      if (i > 0) tail += itemGap;
    }
    let beat = 0;
    let cursor = left;
    items.forEach((item, i) => {
      const e = resolved[i]!;
      const beatX = left + (available * beat) / totalBeats;
      const x = Math.max(cursor, Math.min(beatX, right - suffix[i]!));
      let end = x;
      if (e.geometry) {
        const clip = this.clip(x, frame.y - reach, Math.max(0, right - x + 0.1 * em), frame.h + 2 * reach);
        for (const part of e.geometry.parts) {
          this.text(part.text, unit * part.size, x + part.x * unit, baseline - part.rise * unit, { chord: true }, { clip });
        }
        const s = e.geometry.slash;
        if (s) {
          this.els.push(
            <line
              key={this.key()}
              x1={x + s.bottomX * unit}
              y1={baseline - s.bottom * unit}
              x2={x + s.topX * unit}
              y2={baseline - s.top * unit}
              stroke="#000"
              strokeWidth={s.width * unit}
              strokeLinecap="round"
              clipPath={`url(#${clip})`}
            />,
          );
        }
        if (this.marks && item.kind.type === 'invalid') {
          const y0 = baseline + 0.12 * em;
          const points: string[] = [`${x},${y0}`];
          let wx = x;
          let up = true;
          while (wx < x + e.width) {
            wx += 0.18 * em;
            points.push(`${wx},${y0 + (up ? -0.08 : 0.08) * em}`);
            up = !up;
          }
          this.els.push(
            <polyline key={this.key()} className="screen-mark" points={points.join(' ')} fill="none" stroke={ERROR_COLOR} strokeWidth={Math.max(0.75, 0.06 * em)} />,
          );
        }
        end = x + e.width + itemGap;
      }
      for (let k = 0; k < e.slashes; k++) {
        const slotBeat = item.kind.type === 'continuation' ? beat + k : beat + 1 + k;
        const remaining = (e.slashes - k) * slashWidth + (e.slashes - k - 1) * slashGap;
        const slotCap = right - (i + 1 < items.length ? suffix[i + 1]! + itemGap : 0) - remaining;
        const sx = Math.max(end, Math.min(left + (available * slotBeat) / totalBeats, slotCap));
        const clip = this.clip(left, frame.y - reach, Math.max(0, right - left + 0.1 * em), frame.h + 2 * reach);
        this.text('/', unit, sx, baseline, { chord: true }, { clip });
        end = sx + slashWidth + (k + 1 < e.slashes ? slashGap : itemGap);
      }
      cursor = end;
      beat += item.beats;
    });
  }
}

interface SheetPageProps {
  layout: SheetLayoutResult;
  page: LayoutPage;
  marks: boolean;
  /** Unique per page on the screen, for clip path ids. */
  id: string;
  /** Rendered width; the page keeps its proportions. Defaults to its size in points. */
  width?: number | string;
  height?: number | string;
  className?: string;
  /** Shows only this part of the page (x, y, width, height in points). */
  crop?: [number, number, number, number];
}

export function SheetPage({ layout, page, marks, id, width, height, className, crop }: SheetPageProps): React.ReactElement {
  const painter = new Painter(layout, marks, id);
  painter.drawPage(page);
  const size = layout.format.size;
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={crop ? crop.join(' ') : `0 0 ${size.width} ${size.height}`}
      width={width ?? `${size.width}pt`}
      height={height === 'auto' ? undefined : (height ?? `${size.height}pt`)}
      fontFamily={`"${FONT.family}"`}
      role="img"
      aria-label={`Page ${page.index + 1} of ${page.count}`}
    >
      <rect width={size.width} height={size.height} fill="#fff" />
      {painter.els}
    </svg>
  );
}

