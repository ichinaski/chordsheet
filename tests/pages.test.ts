/// <reference types="node" />
// Ported from Holst's SheetPagesTests.swift, with Holst's fixture sheets (tests/fixtures). Text widths
// come from the character width table, since there is no browser to measure them.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { SheetHeaderText } from '../src/model/header';
import { BLANK_LINE_EM, STAFF_EM, TUNING, descentEm, fontScale, metricsRowGapEm, scaledMetrics } from '../src/model/metrics';
import { ENDING_HEIGHT_EM, FOOTER_HEIGHT, LABEL_EM, PageFormat, layoutSheet, paperPoints, resultEm, showsPageNumbers, type PaperSize, type SheetLayoutResult } from '../src/model/pages';
import { parseSheet } from '../src/model/parser';
import { DEFAULT_STYLE, SETTING_OPTIONS, type SheetStyle } from '../src/model/style';
import { splitSheetText } from '../src/model/text';

const NAMES = ['pop-song', 'jazz-standard', 'lyrics', 'long-song', 'waltz', 'long-notes'];
const LABEL_AIR_EM = 0.2;
const ITEM_CLEARANCE_EM = 0.1;

interface SheetText {
  title: string;
  artist: string;
  body: string;
}

function fixture(name: string): SheetText {
  const split = splitSheetText(readFileSync(join(__dirname, 'fixtures', `${name}.txt`), 'utf8'));
  return { title: split.details.title ?? '', artist: split.details.artist ?? '', body: split.body };
}

const style = (edit: Partial<SheetStyle> = {}): SheetStyle => ({ ...DEFAULT_STYLE, ...edit });
const body = (text: string): SheetText => ({ title: '', artist: '', body: text });

function laidOut(text: SheetText, s: SheetStyle = style(), paper: PaperSize = 'a4', header?: SheetHeaderText): SheetLayoutResult {
  return layoutSheet(parseSheet(text.body).song, header ?? { title: text.title, artist: text.artist, notes: '' }, s, paper);
}

const fullHeader = (text: SheetText): SheetHeaderText => ({ title: text.title, artist: text.artist, notes: 'Live at the harbour · Tempo 96 · 6/8 · Capo 2' });
const lines = (r: SheetLayoutResult) => r.pages.flatMap((p) => p.rows).flatMap((p) => p.row.lines);
const unshrunk = (text: SheetText, s: SheetStyle = style()) => laidOut(text, { ...s, fitToOnePage: 'off' });

describe('pages', () => {
  test.each(NAMES)('fixture %s reads without errors', (name) => {
    expect(parseSheet(fixture(name).body).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  test('the page format turns the paper for landscape', () => {
    const landscape = new PageFormat('a4', 'landscape');
    expect([landscape.size.width, landscape.size.height]).toEqual([paperPoints('a4').height, paperPoints('a4').width]);
    expect(landscape.printWidth).toBeGreaterThan(new PageFormat('a4').printWidth);
    expect(new PageFormat('letter').printWidth).toBeGreaterThan(new PageFormat('a4').printWidth);
  });

  test('compact has smaller margins', () => {
    const compact = new PageFormat('a4', 'portrait', 'compact');
    expect(compact.margin).toBeLessThan(new PageFormat('a4').margin);
    expect(compact.printHeight).toBeGreaterThan(new PageFormat('a4').printHeight);
    const result = laidOut(fixture('pop-song'), style({ layout: 'compact' }));
    expect(result.format.margin).toBe(compact.margin);
  });

  test('rows fill the print width in both orientations', () => {
    for (const orientation of ['portrait', 'landscape'] as const) {
      const result = laidOut(fixture('pop-song'), style({ orientation }));
      const em = resultEm(result);
      for (const line of lines(result)) {
        const total = line.widthsEm.reduce((a, b) => a + b, 0) * em;
        if (line.bars.length <= 4) expect(total).toBeLessThanOrEqual(result.format.printWidth + 1e-6);
        else expect(Math.abs(total - result.format.printWidth)).toBeLessThan(1e-6);
      }
    }
    const eight = body('| Cmaj7 '.repeat(8) + '|');
    const smallest = (s: SheetStyle) => Math.min(1, ...lines(laidOut(eight, s)).flatMap((l) => l.barFits.map((f) => f.scale)));
    expect(smallest(style({ orientation: 'landscape' }))).toBeGreaterThan(smallest(style()));
    expect(smallest(style())).toBeLessThan(1);
  });

  test('each blank line adds space', () => {
    const gap = (text: string) => {
      const r = laidOut(body(text));
      const rows = r.pages[0]!.rows;
      return (rows[1]!.y - rows[0]!.y - rows[0]!.row.height) / resultEm(r);
    };
    const rowGap = metricsRowGapEm(laidOut(body('| C |')).metrics);
    expect(Math.abs(gap('| C |\n| G |') - rowGap)).toBeLessThan(1e-9);
    expect(Math.abs(gap('| C |\n\n| G |') - (rowGap + BLANK_LINE_EM))).toBeLessThan(1e-9);
    expect(Math.abs(gap('| C |\n\n\n| G |') - (rowGap + 2 * BLANK_LINE_EM))).toBeLessThan(1e-9);
  });

  test('notes, labels and endings share the row gap', () => {
    const staffGap = (text: string, rowGap: SheetStyle['rowGap'] = 'medium') => {
      const r = laidOut(body(text), style({ rowGap }));
      const em = resultEm(r);
      const rows = r.pages[0]!.rows.filter((p) => p.row.lines.length > 0);
      const top = (p: (typeof rows)[number]) => p.y + (p.row.sectionLabel !== null ? LABEL_EM + p.row.lines[0]!.topGapEm : 0) * em;
      return (top(rows[1]!) - top(rows[0]!)) / em - STAFF_EM;
    };
    const gap = 2;
    expect(Math.abs(staffGap('| C |\n| G |') - gap)).toBeLessThan(1e-9);
    expect(Math.abs(staffGap('| C "rit." |\n| 1. G |') - gap)).toBeLessThan(1e-9);
    expect(Math.abs(staffGap('[A]\n| C |\n[B]\n| G |') - gap)).toBeLessThan(1e-9);
    const noteAndLabel = staffGap('[A]\n| C "rit." |\n[B]\n| G |');
    expect(noteAndLabel).toBeGreaterThanOrEqual(gap);
    expect(noteAndLabel).toBeLessThan(gap + 0.7);
    expect(staffGap('[A]\n| C "rit." |\n[B]\n| 1. G :|')).toBeGreaterThan(noteAndLabel + 0.3);
    expect((['small', 'medium', 'large'] as const).map((g) => Math.round(staffGap('| C |\n| G |', g) * 1e9) / 1e9)).toEqual([1, 2, 3]);
  });

  test('repeat counts and endings add no row height', () => {
    const height = (text: string) => laidOut(body(text)).pages[0]!.rows[0]!.row.height;
    expect(height('|: C | F :|x3')).toBe(height('| C | F |'));
    expect(height('| C | 1. F :| 2. G |')).toBe(height('| C | F | G |'));
  });

  test('ending brackets clear the row above and section labels', () => {
    for (const rowGap of ['small', 'medium', 'large'] as const) {
      const r = laidOut(body('| C | Am | F | G |\n|: C | 1. F :| 2. G |'), style({ rowGap }));
      const em = resultEm(r);
      const rows = r.pages[0]!.rows;
      const prevBottom = rows[0]!.y + rows[0]!.row.height;
      const room = descentEm(scaledMetrics(r.metrics, 1)) + ITEM_CLEARANCE_EM;
      expect(rows[1]!.y - ENDING_HEIGHT_EM * em, rowGap).toBeGreaterThanOrEqual(prevBottom + room * em - 1e-6);
      const labelled = laidOut(body('[Chorus]\n|: 1. C :| 2. G |'), style({ rowGap }));
      const line = labelled.pages[0]!.rows[0]!.row.lines[0]!;
      expect(LABEL_EM + line.topGapEm - ENDING_HEIGHT_EM, rowGap).toBeGreaterThanOrEqual(LABEL_EM - LABEL_AIR_EM - 1e-6);
      const later = laidOut(body('[Chorus]\n|: C | F | 1. F :| 2. G |'), style({ rowGap }));
      expect(later.pages[0]!.rows[0]!.row.lines[0]!.topGapEm, rowGap).toBe(0);
    }
    const filler = Array(40).fill('| C | F | G | C |').join('\n');
    const continued = laidOut(body(`[Verse]\n${filler}\n|: C | 1. F :| 2. G |\n${filler}`));
    const second = continued.pages[1]!;
    if (second.rows[0]!.continuedLabel !== null && second.rows[0]!.row.lines[0]?.bars.some((b) => b.ending !== null)) {
      const em = resultEm(continued);
      expect(second.rows[0]!.y - ENDING_HEIGHT_EM * em).toBeGreaterThanOrEqual((LABEL_EM - LABEL_AIR_EM) * em - 1e-6);
    }
  });

  test("repeat counts take an ending's room", () => {
    for (const layout of ['normal', 'compact'] as const) {
      const plain = laidOut(body('| C | F |\n| C | F |'), style({ layout }));
      const ending = laidOut(body('| C | F |\n| C | 1. F |'), style({ layout }));
      const repeated = laidOut(body('| C | F |\n|: C | F :|x3'), style({ layout }));
      expect(Math.abs(repeated.pages[0]!.rows[1]!.y - ending.pages[0]!.rows[1]!.y)).toBeLessThan(1e-9);
      expect(Math.abs(repeated.pages[0]!.rows[1]!.row.height - plain.pages[0]!.rows[1]!.row.height)).toBeLessThan(1e-9);
    }
  });

  test('blank lines add to the row gap in both densities', () => {
    const gap = (r: SheetLayoutResult) => (r.pages[0]!.rows[1]!.y - r.pages[0]!.rows[0]!.y - r.pages[0]!.rows[0]!.row.height) / resultEm(r);
    const normal = laidOut(body('| C |\n\n| G |'));
    const compact = laidOut(body('| C |\n\n| G |'), style({ layout: 'compact' }));
    expect(Math.abs(gap(compact) - gap(normal))).toBeLessThan(1e-9);
    expect(Math.abs(gap(compact) - (metricsRowGapEm(compact.metrics) + BLANK_LINE_EM))).toBeLessThan(1e-9);
  });

  test('page counts follow the paper and orientation', () => {
    const text = fixture('long-song');
    const pages = (paper: PaperSize, orientation: SheetStyle['orientation']) => laidOut(text, style({ orientation }), paper).pages.length;
    expect(pages('a4', 'portrait')).toBeGreaterThanOrEqual(2);
    expect(pages('a4', 'landscape')).toBeGreaterThan(pages('a4', 'portrait'));
    expect(pages('letter', 'portrait')).toBeGreaterThanOrEqual(pages('a4', 'portrait'));
    expect(laidOut(text, style(), 'letter').format.paper).toBe('letter');
  });

  test('the font size scales the sheet and a busy bar shrinks only its own chords', () => {
    for (const { value: size } of SETTING_OPTIONS.fontSize) {
      expect(Math.abs(laidOut(fixture('waltz'), style({ fontSize: size })).scale - fontScale(size))).toBeLessThan(1e-9);
      const result = laidOut(fixture('jazz-standard'), style({ fontSize: size }));
      const scales = lines(result).flatMap((l) => l.barFits.map((f) => f.scale));
      expect(Math.abs(result.scale - fontScale(size))).toBeLessThan(1e-9);
      expect(scales.every((s) => s > 0 && s <= 1)).toBe(true);
      expect(scales.some((s) => s < 1) && scales.some((s) => s === 1), size).toBe(true);
    }
  });

  test('a one-bar jazz sheet keeps its size and big chords', () => {
    const result = laidOut(body('| Bbmaj7#11 F#m7b5 |'));
    expect(Math.abs(result.scale - fontScale('medium'))).toBeLessThan(1e-9);
    const fit = result.pages[0]!.rows[0]!.row.lines[0]!.barFits[0]!;
    expect(fit.scale > 0 && fit.scale <= 1).toBe(true);
    const pop = laidOut(body('| C | F | G | C |'));
    expect(pop.pages[0]!.rows[0]!.row.lines[0]!.barFits.every((f) => f.scale === 1 && f.busy === 0 && f.marginEm === 0.5)).toBe(true);
  });

  test('page numbers print only on sheets of two pages or more', () => {
    expect(showsPageNumbers(true, 1)).toBe(false);
    expect(showsPageNumbers(true, 2)).toBe(true);
    expect(showsPageNumbers(false, 3)).toBe(false);
    expect(laidOut(fixture('long-song')).pages.every((p) => p.showsNumber)).toBe(true);
    expect(laidOut(fixture('waltz')).pages.some((p) => p.showsNumber)).toBe(false);
    expect(laidOut(fixture('long-song'), style({ pageNumbers: false })).pages.some((p) => p.showsNumber)).toBe(false);
  });

  test('the footer takes room from the page', () => {
    const pages = unshrunk(body(Array(60).fill('| C | F | G | C |').join('\n'))).pages;
    expect(pages.length >= 2 && pages.every((p) => p.showsNumber)).toBe(true);
    for (const page of pages) {
      const last = page.rows.at(-1)!;
      expect(last.y + last.row.height).toBeLessThanOrEqual(new PageFormat('a4').printHeight - FOOTER_HEIGHT + 1e-9);
    }
  });

  const justOverOnePage = (s: SheetStyle) => {
    const text = (rows: number) => body(Array(rows).fill('| C | F | G | C |').join('\n'));
    let rows = 1;
    while (unshrunk(text(rows), s).pages.length === 1) rows++;
    return text(rows);
  };

  test('auto-shrinks a sheet that just misses one page', () => {
    const auto = laidOut(justOverOnePage(style()));
    expect(auto.pages.length).toBe(1);
    const medium = fontScale('medium');
    expect(auto.scale).toBeLessThan(medium);
    expect(auto.scale).toBeGreaterThanOrEqual(0.85 * medium - 1e-9);
    expect(auto.length).toBe(`Shrunk to 1 page at ${Math.round((auto.scale / medium) * 100)}%`);
    expect(auto.pages[0]!.showsNumber).toBe(false);
    const large = laidOut(justOverOnePage(style({ fontSize: 'large' })), style({ fontSize: 'large' }));
    expect(large.pages.length).toBe(1);
    expect(large.scale).toBeLessThan(fontScale('large'));
    expect(large.scale).toBeGreaterThanOrEqual(0.85 * fontScale('large'));
  });

  test('prints a long sheet at the font size over its pages', () => {
    const long = laidOut(fixture('long-song'), style({ fontSize: 'large' }));
    expect(Math.abs(long.scale - fontScale('large'))).toBeLessThan(1e-9);
    expect(long.pages.length).toBeGreaterThan(1);
    expect(long.length.startsWith('About')).toBe(true);
  });

  test('a long run of notes breaks across pages', () => {
    const result = laidOut(fixture('long-notes'));
    expect(result.pages.length).toBeGreaterThanOrEqual(2);
    const first = result.pages[0]!.rows[0]!;
    expect(first.row.lines.length).toBe(1);
    expect(first.row.notes.length).toBe(1);
    expect(result.pages[1]!.rows[0]!.continuedLabel).toBe('Verse (cont.)');
    expect(result.pages.every((p) => p.showsNumber && p.count === result.pages.length)).toBe(true);
    expect(result.pages.flatMap((p) => p.rows).flatMap((p) => p.row.notes).length).toBe(70);
  });

  const LONG_BLOCKS: Record<string, SheetText> = {
    'huge-note': body('[Verse]\n| C |\n"' + Array.from({ length: 600 }, (_, i) => `word${i}`).join(' ') + '"'),
    'huge-word': body('| C |\n"' + 'x'.repeat(4000) + '"'),
    'huge-row': body('[Verse]\n' + '| C '.repeat(200) + '|'),
  };

  test.each([...NAMES, ...Object.keys(LONG_BLOCKS).sort()])('every block of %s is drawn inside its page', (name) => {
    const text = LONG_BLOCKS[name] ?? fixture(name);
    const styles = [style(), style({ orientation: 'landscape' }), style({ layout: 'compact' }), style({ fontSize: 'extraLarge' }), style({ pageNumbers: false })];
    for (const header of [{ title: text.title, artist: text.artist, notes: '' }, fullHeader(text)]) {
      for (const paper of ['a4', 'letter'] as const) {
        for (const s of styles) {
          const result = laidOut(text, s, paper, header);
          const placed = result.pages.flatMap((p) => p.rows);
          const tops = placed.map((p) => p.row.top);
          expect(tops).toEqual([...tops].sort((a, b) => a - b));
          expect(new Set(tops).size).toBe(tops.length);
          expect(result.pages.every((p) => p.count === result.pages.length)).toBe(true);
          expect(result.length).toContain(result.pages.length === 1 ? '1 page' : `${result.pages.length} pages`);
          for (const page of result.pages) {
            const room = result.format.printHeight - (page.showsNumber ? FOOTER_HEIGHT : 0);
            for (const p of page.rows) {
              expect(p.y).toBeGreaterThanOrEqual(-1e-6);
              expect(p.y + p.row.height).toBeLessThanOrEqual(room + 1e-6);
            }
            page.rows.slice(1).forEach((p, k) => expect(page.rows[k]!.y + page.rows[k]!.row.height).toBeLessThanOrEqual(p.y + 1e-6));
          }
        }
      }
    }
  });

  test.each(NAMES)('the first row of %s starts below the measured header', (name) => {
    const text = fixture(name);
    for (const s of [style(), style({ layout: 'compact' })]) {
      for (const header of [{ title: text.title, artist: text.artist, notes: '' }, fullHeader(text)]) {
        const result = laidOut(text, s, 'a4', header);
        const first = result.pages[0]!.rows[0]!;
        const row = result.headerRow!;
        expect(Math.abs(first.y - (row.heightEm + TUNING.headerGapEm) * resultEm(result))).toBeLessThan(1e-6);
      }
    }
  });
});
