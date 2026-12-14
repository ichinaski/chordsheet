/// <reference types="node" />
// Ported from Holst's SheetHeaderRowTests.swift and SheetChordGeometryTests.swift.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { busySizes, placeChord, type ChordParts, type ChordGeometry } from '../src/model/display';
import { ARTIST_EM, HEADER_LINE_RATIO, NOTES_EM, TITLE_EM, headerRow, itemLines, type HeaderItem, type HeaderRow, type HeaderSlot } from '../src/model/header';
import { TIME_SIGNATURE_EM, TIME_SIGNATURE_GAP_EM, TIME_SIGNATURE_LEAD_EM, STAFF_PADDING_EM, barFit, insets, plainMeasure, textWidthEm } from '../src/model/layout';
import { TUNING, makeMetrics, rowSlashDepth, scaledMetrics, slashDepthFor, LINE_GAP_EM } from '../src/model/metrics';
import { BAR_NOTES_GAP_EM, layoutSheet } from '../src/model/pages';
import { parseSheet } from '../src/model/parser';
import { DEFAULT_STYLE } from '../src/model/style';
import { splitSheetText } from '../src/model/text';

const WIDTH = 40;
const GAP_EM = 1;
const item = (row: HeaderRow | null, slot: HeaderSlot): HeaderItem | undefined => row?.items.find((i) => i.slot === slot);
const header = (h: Partial<{ title: string; artist: string; notes: string }>) => ({ title: '', artist: '', notes: '', ...h });

describe('header row', () => {
  test('no row when all three are empty', () => {
    expect(headerRow(header({}), WIDTH)).toBeNull();
    expect(headerRow(header({ title: ' ', notes: '  ' }), WIDTH)).toBeNull();
    expect(headerRow(header({ title: 'T', artist: 'A', notes: 'N' }), WIDTH)?.items.map((i) => i.text)).toEqual(['A', 'T', 'N']);
    expect(headerRow(header({ artist: 'A' }), WIDTH)?.items.map((i) => i.slot)).toEqual(['artist']);
  });

  test('sizes follow the roles and the tuning', () => {
    const row = headerRow(header({ title: 'Title', artist: 'Artist', notes: 'Notes' }), WIDTH)!;
    const [title, artist, notes] = [item(row, 'title')!, item(row, 'artist')!, item(row, 'notes')!];
    expect(title.bold && !artist.bold).toBe(true);
    expect(title.sizeEm > artist.sizeEm && artist.sizeEm > notes.sizeEm).toBe(true);
    const big = headerRow(header({ title: 'T' }), WIDTH, { ...TUNING, titleSize: 2 })!;
    expect(Math.abs(big.items[0]!.sizeEm - 2 * title.sizeEm)).toBeLessThan(1e-9);
    expect(Math.abs(big.heightEm - 2 * title.sizeEm * HEADER_LINE_RATIO)).toBeLessThan(1e-9);
  });

  test('a hidden one leaves its place empty', () => {
    expect(headerRow(header({ title: 'Title' }), WIDTH)!.items.map((i) => i.slot)).toEqual(['title']);
    const withSide = headerRow(header({ title: 'Title', artist: 'Artist' }), WIDTH)!;
    expect(withSide.items.map((i) => i.slot)).toEqual(['artist', 'title']);
    expect(withSide.items.map((i) => i.text)).toEqual(['Artist', 'Title']);
  });

  test('short texts keep their sizes', () => {
    const row = headerRow(header({ title: 'Title', artist: 'Artist', notes: 'Notes' }), 80)!;
    expect(row.items.map((i) => i.text)).toEqual(['Artist', 'Title', 'Notes']);
    expect(row.items.map((i) => i.sizeEm)).toEqual([ARTIST_EM, TITLE_EM, NOTES_EM]);
  });

  test('colliding sides wrap, shrink and are cut before the title does', () => {
    const long = 'Wide words '.repeat(12);
    const row = headerRow(header({ title: 'A Fair Title', artist: long, notes: long }), WIDTH)!;
    const [artist, notes, title] = [item(row, 'artist')!, item(row, 'notes')!, item(row, 'title')!];
    expect(title.text).toBe('A Fair Title');
    expect(title.sizeEm).toBe(TITLE_EM);
    expect(artist.text.endsWith('…') && notes.text.endsWith('…')).toBe(true);
    expect(artist.sizeEm).toBeLessThan(ARTIST_EM);
    const wrapped = item(headerRow(header({ title: 'A Fair Title', notes: 'Capo 2, swing feel, play softly with brushes' }), 30), 'notes')!;
    expect(itemLines(wrapped).length).toBeGreaterThan(1);
    expect(wrapped.text.includes('…')).toBe(false);
    expect(wrapped.sizeEm).toBe(NOTES_EM);
    expect(itemLines(artist).length).toBe(3);
    expect(itemLines(notes).length).toBe(3);
  });

  test('a title with empty sides may use the whole width', () => {
    const title = 'Long '.repeat(7) + 'title';
    const alone = headerRow(header({ title }), WIDTH)!;
    const crowded = headerRow(header({ title, artist: 'Artist Name', notes: 'Some notes here' }), WIDTH)!;
    expect(alone.items[0]!.text).toBe(title);
    expect(alone.items[0]!.sizeEm).toBe(TITLE_EM);
    const wrapped = item(crowded, 'title')!;
    expect(itemLines(wrapped).length).toBe(2);
    expect(itemLines(wrapped).join(' ')).toBe(title);
    expect(crowded.heightEm).toBeGreaterThan(alone.heightEm);
  });

  test('a title too wide even alone shrinks, then is cut', () => {
    const title = headerRow(header({ title: 'Word '.repeat(60) }), WIDTH)!.items[0]!;
    expect(title.sizeEm).toBeLessThan(TITLE_EM);
    expect(title.text.endsWith('…')).toBe(true);
  });

  test('the layout draws the row and the first row starts below it', () => {
    const result = layoutSheet(parseSheet('| C |').song, header({ title: 'Title', artist: 'Artist' }), DEFAULT_STYLE, 'a4');
    expect(result.headerRow).not.toBeNull();
    const none = layoutSheet(parseSheet('| C |').song, header({}), DEFAULT_STYLE, 'a4');
    expect(none.headerRow).toBeNull();
    expect(none.pages[0]!.showsHeader).toBe(false);
  });

  test('the pop title is not cut at Large or Extra Large', () => {
    const split = splitSheetText(readFileSync(join(__dirname, 'fixtures', 'pop-song.txt'), 'utf8'));
    for (const fontSize of ['large', 'extraLarge'] as const) {
      const result = layoutSheet(parseSheet(split.body).song, header({ title: split.details.title ?? '', artist: split.details.artist ?? '' }), { ...DEFAULT_STYLE, fontSize }, 'a4');
      expect(item(result.headerRow, 'title')!.text, fontSize).toBe('Paper Boats');
    }
  });

  test('header texts keep to their room', () => {
    const long = 'Wide '.repeat(30);
    const row = headerRow(header({ title: 'A Title Of Some Length', artist: long, notes: long }), WIDTH)!;
    const title = item(row, 'title')!;
    for (const side of [item(row, 'artist')!, item(row, 'notes')!]) {
      expect(side.roomEm + GAP_EM + title.roomEm / 2).toBeLessThanOrEqual(WIDTH / 2 + 1e-9);
    }
    const two = headerRow(header({ artist: long, notes: long }), WIDTH)!;
    expect(two.items.reduce((s, i) => s + i.roomEm, 0) + GAP_EM).toBeLessThanOrEqual(WIDTH + 1e-9);
  });
});

describe('tuning in the layout', () => {
  const lay = (text = '| C | F | G | C |', edit = {}, tuning = TUNING) => layoutSheet(parseSheet(text).song, header({ title: 'T', artist: 'A' }), { ...DEFAULT_STYLE, ...edit }, 'a4', undefined, tuning);

  test('margins come from the tuning', () => {
    const tuning = { ...TUNING, marginNormalMM: 20, marginCompactMM: 2 };
    expect(Math.abs(lay(undefined, {}, tuning).format.margin - (20 * 72) / 25.4)).toBeLessThan(1e-9);
    expect(Math.abs(lay(undefined, { layout: 'compact' }, tuning).format.margin - (2 * 72) / 25.4)).toBeLessThan(1e-9);
  });

  test('defaults are the shipped values', () => {
    expect(TUNING.chordHeight).toBe(0.85);
    expect([TUNING.smallPt, TUNING.mediumPt, TUNING.largePt, TUNING.extraLargePt]).toEqual([14.5, 16.5, 18.5, 20.5]);
  });

  test('compact gives fewer or equal pages and smaller margins', () => {
    for (const name of ['pop-song', 'jazz-standard', 'lyrics', 'long-song', 'waltz', 'long-notes']) {
      const split = splitSheetText(readFileSync(join(__dirname, 'fixtures', `${name}.txt`), 'utf8'));
      const song = parseSheet(split.body).song;
      const h = header({ title: split.details.title ?? '', artist: split.details.artist ?? '' });
      const normal = layoutSheet(song, h, DEFAULT_STYLE, 'a4').pages.length;
      expect(layoutSheet(song, h, { ...DEFAULT_STYLE, layout: 'compact' }, 'a4').pages.length, name).toBeLessThanOrEqual(normal);
    }
    expect(lay(undefined, { layout: 'compact' }).format.margin).toBeLessThan(lay().format.margin);
  });

  test('a slash chord adds no height', () => {
    const plain = lay('| C | G7 | Am | Dm7 |');
    const slash = lay('| C/E | G7/B | Am/G | Dm7/G |');
    expect(plain.pages[0]!.rows[0]!.row.height).toBe(slash.pages[0]!.rows[0]!.row.height);
  });
});

describe('chord geometry', () => {
  const sizes = { accidental: 1, raised: TUNING.raisedSize, slashChord: TUNING.slashChordSize };
  const parts = (base: string, raised = '', bass = ''): ChordParts => ({ base, accidental: '', quality: '', raised, bass });
  const place = (p: ChordParts, depth = 1): ChordGeometry => placeChord(p, sizes, TUNING, 0.7, depth, () => 0, textWidthEm);
  const part = (g: ChordGeometry, text: string) => g.parts.find((x) => x.text === text);

  test('a slash chord reads like a fraction', () => {
    const cap = 0.7;
    const size = TUNING.slashChordSize;
    const g = place(parts('D', '7', '/F#'));
    const root = part(g, 'D')!;
    const raised = part(g, '7')!;
    const slash = g.slash!;
    const bass = part(g, 'F#')!;
    expect(root.size === size && bass.size === size).toBe(true);
    expect(Math.abs(root.rise + size * cap - cap)).toBeLessThan(1e-9);
    expect(raised.size).toBe(size * TUNING.raisedSize);
    expect(raised.rise).toBeGreaterThan(root.rise);
    expect(Math.abs(slash.topX - slash.bottomX - TUNING.slashSlant * (slash.top - slash.bottom))).toBeLessThan(1e-9);
    expect(slash.bottomX).toBeLessThan(raised.x + textWidthEm('7') * raised.size);
    expect(bass.x).toBeGreaterThan(slash.bottomX);
    expect(bass.rise).toBe(0);
    expect(slash.bottom).toBeLessThan(bass.rise);
    expect(part(place(parts('D', '7')), 'D')).toEqual({ text: 'D', size: 1, x: 0, rise: 0 });
  });

  test('a two-digit time signature gets room for both digits', () => {
    const bars = parseSheet('| 3/4 G | 12/8 G |').song.sections[0]!.rows[0]!.bars;
    const reach = { left: 0, right: 0 };
    expect(Math.abs(insets(bars[1]!, reach).left - insets(bars[0]!, reach).left - TIME_SIGNATURE_EM)).toBeLessThan(1e-9);
  });

  test('a slash chord keeps to the gap below its row', () => {
    for (const depth of [1, 0.3, 0.15, 0.05]) {
      const g = place(parts('G', '', '/B'), depth);
      expect(-g.slash!.bottom).toBeLessThanOrEqual(depth + 1e-9);
      expect(-part(g, 'B')!.rise).toBeLessThanOrEqual(depth + 1e-9);
    }
    const normal = makeMetrics('normal');
    expect(rowSlashDepth(scaledMetrics(normal, 0.7))).toBe(rowSlashDepth(normal));
    expect(slashDepthFor(normal, BAR_NOTES_GAP_EM)).toBeLessThan(slashDepthFor(normal, LINE_GAP_EM));
    expect(slashDepthFor(normal, BAR_NOTES_GAP_EM)).toBeLessThan(rowSlashDepth(normal));
  });

  test('bars know how deep their slash chords may reach', () => {
    const result = layoutSheet(parseSheet('| C/E | G/B "rit." | C | C | C | C | C | C | C/G |').song, header({}), DEFAULT_STYLE, 'a4');
    const lines = result.pages[0]!.rows.flatMap((p) => p.row.lines);
    const first = lines[0]!.barFits;
    expect(first[1]!.slashDepth).toBe(slashDepthFor(result.metrics, BAR_NOTES_GAP_EM));
    expect(lines.length).toBeGreaterThan(1);
    expect(first[0]!.slashDepth).toBe(slashDepthFor(result.metrics, LINE_GAP_EM));
    expect(lines.at(-1)!.barFits.at(-1)!.slashDepth).toBe(rowSlashDepth(result.metrics));
  });

  test('busy bars shrink raised parts and slash chords to the floor', () => {
    expect(busySizes(sizes, 0, 0.5)).toEqual(sizes);
    const floor = busySizes(sizes, 1, 0.5);
    expect([floor.raised, floor.slashChord, floor.accidental]).toEqual([0.5, 0.5, sizes.accidental]);
    expect(Math.abs(busySizes(sizes, 1, 0.3).raised - 0.3)).toBeLessThan(1e-9);
    expect(busySizes(sizes, 1, 0.9).raised).toBe(sizes.raised);
  });

  test('busy bars keep their chord size until their parts are smallest', () => {
    const bar = parseSheet('| Bm7b5 E7b9/G# |').song.sections[0]!.rows[0]!.bars[0]!;
    let sawBusy = false;
    for (let step = 160; step >= 20; step--) {
      const fit = barFit(bar, step / 10, plainMeasure());
      if (fit.scale < 1) expect(fit.busy).toBe(1);
      if (fit.busy > 0 && fit.busy < 1) {
        sawBusy = true;
        expect(fit.scale).toBe(1);
      }
    }
    expect(sawBusy).toBe(true);
  });

  test('a time signature sits close to the bar line', () => {
    const bar = parseSheet('| 3/4 G |').song.sections[0]!.rows[0]!.bars[0]!;
    const left = insets(bar, { left: 0, right: 0 }).left;
    expect(Math.abs(left - (TIME_SIGNATURE_LEAD_EM + TIME_SIGNATURE_EM + TIME_SIGNATURE_GAP_EM))).toBeLessThan(1e-9);
    expect(left).toBeLessThan(STAFF_PADDING_EM + 1.1);
  });
});
