// Ported from Holst's SheetLayoutTests.swift and SheetPagesTests.swift: the parts of the layout this port
// keeps (Holst's older stacking helpers are not used by its painter any more and were not ported).
// Exact widths use a measure with a width factor of 1, as Holst's `ItemText.plain` does.

import { describe, expect, test } from 'vitest';
import { itemText } from '../src/model/display';
import {
  PACKED_STAFF_PADDING_EM,
  PART_GAP_EM,
  STAFF_LEAD_EM,
  STAFF_PADDING_EM,
  THICK_EM,
  THIN_EM,
  TIME_SIGNATURE_EM,
  TIME_SIGNATURE_GAP_EM,
  TIME_SIGNATURE_LEAD_EM,
  barFit,
  barLineBetween,
  barWidths,
  chordsWidth,
  columnSigns,
  fixedWidth,
  hasInvalid,
  insets,
  isPacked,
  itemsWidth,
  needEm,
  plainMeasure,
  sheetRows,
  showsStart,
  signLeftEm,
  signRightEm,
  textOffset,
  textWidthEm,
  timeBeforeRepeatStart,
} from '../src/model/layout';
import { TUNING } from '../src/model/metrics';
import { PageFormat, findFitScale, layoutSheet, lengthText, paginate, type SheetBlock } from '../src/model/pages';
import { parseSheet } from '../src/model/parser';
import { barItems } from '../src/model/sheet';
import { DEFAULT_STYLE, likelyPaper } from '../src/model/style';
import { SYNTAX_RULES, searchSyntax } from '../src/model/syntaxGuide';

const oneRow = (text: string) => parseSheet(text).song.sections[0]!.rows[0]!.bars;
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);
function plain() {
  const m = plainMeasure();
  m.chordFactor = 1;
  m.noteFactor = 1;
  return m;
}

describe('item text', () => {
  test('shows chords in app style keeping the spelling', () => {
    expect(oneRow('| Bbmaj7 | A#m7 | C^ | Bh7 | Co7 | C/E |').map((b) => itemText(barItems(b)[0]!))).toEqual([
      'B♭maj7', 'A♯m7', 'Cmaj7', 'Bm7♭5', 'C°7', 'C/E',
    ]);
    expect(itemText(barItems(oneRow('| Cmi7b5b9 |')[0]!)[0]!)).toBe('Cm7♭5♭9');
    const found = oneRow('| NC | Cmaj8 |');
    expect(itemText(barItems(found[0]!)[0]!)).toBe('N.C.');
    expect(itemText(barItems(found[1]!)[0]!)).toBe('Cmaj8');
  });
});

describe('grid', () => {
  const drawnRows = (text: string) => parseSheet(text).song.sections.map((s) => sheetRows(s.rows).map((r) => r.lines.map((l) => l.length)));

  test('rows are as typed and wrap after eight bars', () => {
    expect(drawnRows('C F\n| C | F | G | C |\n| C | D | E | F | G | A |\n' + 'C '.repeat(16) + '\n"note"')).toEqual([[[2], [4], [6], [8, 8]]]);
    expect(drawnRows('C F\nC F G C')).toEqual([[[2], [4]]]);
    expect(drawnRows('C D\nE F\n\nG A\n"note"\nB C')).toEqual([[[2], [2], [2], [2]]]);
    expect(drawnRows('"intro note"\nC D')).toEqual([[[], [2]]]);
  });

  test('blank lines and notes stay with their rows', () => {
    const rows = sheetRows(parseSheet('C D\n\nG A\n"note"').song.sections[0]!.rows);
    expect(rows.map((r) => `${r.blankLinesBefore > 0} ${JSON.stringify(r.notes.map((n) => n.text))} ${r.line}`)).toEqual(['false [] 1', 'true ["note"] 3']);
  });
});

describe('chord sizes', () => {
  test('estimates text widths', () => {
    close(textWidthEm('C'), 0.74);
    close(textWidthEm('Cm7'), 0.74 + 0.9 + 0.66);
    close(textWidthEm('B♭'), 0.66 + 0.43);
  });

  test('needs room for chords and slashes', () => {
    const found = oneRow('| C | Cm7 F7 | C / / G | / / G |');
    const w = textWidthEm;
    const m = plain();
    close(chordsWidth(found[0]!, m), w('C') + 0.35);
    const raised = TUNING.raisedSize;
    close(chordsWidth(found[1]!, m), w('C') + w('m') + raised * w('7') + 0.35 + w('F') + raised * w('7') + 0.35);
    const slashes = 2 * 0.38 + 0.3;
    close(chordsWidth(found[2]!, m), w('C') + 0.35 + slashes + 0.35 + w('G') + 0.35);
    close(chordsWidth(found[3]!, m), slashes + 0.35 + w('G') + 0.35);
    expect(chordsWidth(oneRow('| C | % | |')[1]!, m)).toBe(2);
  });

  test('measures with the text the app shows', () => {
    const bar = oneRow('| C |')[0]!;
    const wide = plain();
    wide.text = () => 'B♭maj7';
    wide.parts = () => ({ base: 'B', accidental: '♭', quality: '', raised: 'maj7', bass: '' });
    expect(chordsWidth(bar, wide)).toBeGreaterThan(chordsWidth(bar, plain()));
    expect(needEm(bar, wide)).toBeGreaterThan(needEm(bar, plain()));
  });

  test('a bar needs room for its fixed parts', () => {
    const found = oneRow('| Cm7 F7 |: Am Am/G :|');
    const bigger = plain().scaled(2);
    for (const bar of found) {
      const fixed = fixedWidth(bar);
      expect(needEm(bar, plain())).toBeGreaterThan(fixed);
      close(needEm(bar, bigger) - fixed, 2 * (needEm(bar, plain()) - fixed));
    }
    const p = oneRow('| C | C "accelerando" |');
    expect(needEm(p[1]!, plain())).toBeGreaterThan(needEm(p[0]!, plain()));
    expect(needEm(oneRow('|: C | 1.-3. C :| 4. D |')[1]!, plain())).toBeGreaterThan(needEm(p[0]!, plain()));
  });

  test('counts repeat signs and time signatures', () => {
    const found = oneRow('| C |: C :| 3/4 C |: 3/4 D :|');
    const repeatEm = 0.55 + THIN_EM;
    const clearance = 0.44;
    const lead = THIN_EM / 2 + STAFF_LEAD_EM;
    close(fixedWidth(found[0]!), lead + STAFF_PADDING_EM);
    close(fixedWidth(found[1]!), 2 * (repeatEm + clearance));
    expect(timeBeforeRepeatStart(found[2]!)).toBe(false);
    const time = TIME_SIGNATURE_LEAD_EM + TIME_SIGNATURE_EM + TIME_SIGNATURE_GAP_EM;
    close(fixedWidth(found[2]!), 0.5 + THIN_EM / 2 + time);
    expect(timeBeforeRepeatStart(found[3]!)).toBe(true);
    close(fixedWidth(found[3]!), 2.6 + repeatEm + clearance);
  });

  test('centres each sign on its grid line at its thick stroke', () => {
    const bars = oneRow('|: A | B :||: C D :| E || F |.');
    const signs = Array.from({ length: bars.length + 1 }, (_, i) => barLineBetween(i > 0 ? bars[i - 1]! : null, i < bars.length ? bars[i]! : null, i));
    expect(signs.map((s) => s?.parts)).toEqual([
      ['thick', 'thin', 'dots'],
      ['thin'],
      ['dots', 'thin', 'thick', 'thin', 'dots'],
      ['dots', 'thin', 'thick'],
      ['thin', 'thin'],
      ['thin', 'thick'],
    ]);
    const shared = signs[2]!;
    close(signLeftEm(shared), signRightEm(shared));
    close(signLeftEm(shared), 0.55 + THIN_EM + THICK_EM / 2 - 0.13);
    close(signLeftEm(signs[0]!), THICK_EM / 2);
    close(signRightEm(signs[5]!), THICK_EM / 2);
  });

  test('bars in a column keep the same room for signs', () => {
    const lines = [oneRow('| C | Am | F | G |'), oneRow('|: C | Am :||: F | G :|'), oneRow('| C | G | Am | F | C |')];
    const signs = columnSigns(lines);
    const plainInsets = [0, 1, 2, 3].map((i) => insets(lines[0]![i]!, signs.reach(i, 4)));
    const repeats = [0, 1, 2, 3].map((i) => insets(lines[1]![i]!, signs.reach(i, 4)));
    expect(plainInsets).toEqual(repeats);
    expect(plainInsets[0]!.left).toBeGreaterThan(STAFF_PADDING_EM);
    expect(plainInsets[1]!.right).toBeGreaterThan(STAFF_PADDING_EM);
    expect([0, 1, 2, 3].every((i) => insets(lines[2]![i]!, signs.reach(i, 5)).right - STAFF_PADDING_EM < 1e-9)).toBe(true);
  });
});

describe('bar widths and fit', () => {
  const widthEm = new PageFormat('a4').printWidth / 12;

  test('four bars that fit are a quarter each; fewer stay left-aligned', () => {
    const quarter = widthEm / 4;
    expect(barWidths(oneRow('| C | F | G | C |'), widthEm).every((w) => Math.abs(w - quarter) < 1e-9)).toBe(true);
    expect(barWidths(oneRow('| C | F |'), widthEm)).toEqual([quarter, quarter]);
  });

  test('eight bars and busy rows keep equal widths', () => {
    const eight = barWidths(oneRow('| C | C | C | C | C | C | C | C |'), widthEm);
    expect(eight.length === 8 && eight.every((w) => Math.abs(w - widthEm / 8) < 1e-9)).toBe(true);
    const six = barWidths(oneRow('| Cmaj7 Am7 | C | F | G | Am | Dm |'), widthEm);
    expect(six.length === 6 && six.every((w) => Math.abs(w - widthEm / 6) < 1e-9)).toBe(true);
  });

  test('packed final and double bar lines keep room for their strokes', () => {
    expect(fixedWidth(oneRow('| C |.')[0]!, true)).toBeGreaterThanOrEqual(THIN_EM + PART_GAP_EM + THICK_EM / 2 + PACKED_STAFF_PADDING_EM - 1e-9);
    expect(fixedWidth(oneRow('| C ||')[0]!, true)).toBeGreaterThanOrEqual(THIN_EM + PART_GAP_EM / 2 + PACKED_STAFF_PADDING_EM - 1e-9);
  });

  test('a bar packs its whitespace before lowering its font size', () => {
    const bar = oneRow('| Cmaj7 Am7 |')[0]!;
    const m = plain();
    const normalNeed = (itemsWidth(barItems(bar), m, 0.35, false) * m.chordEm) / 0.94;
    const normalColumn = fixedWidth(bar, false) + normalNeed;
    const normal = barFit(bar, normalColumn + 1, m);
    expect(isPacked(normal) || normal.scale !== 1).toBe(false);
    const packed = barFit(bar, normalColumn - 0.5, m);
    expect(isPacked(packed) && packed.scale === 1).toBe(true);
    const shrunk = barFit(bar, normalColumn * 0.5, m);
    expect(isPacked(shrunk) && shrunk.scale < 1).toBe(true);
    const fits = oneRow('| Cmaj7 Am7 Dm7 G7 | C | F | G |').map((b) => barFit(b, 10, m));
    expect(fits[0]!.scale).toBeLessThan(1);
    expect(fits.slice(1).every((f) => !isPacked(f) && f.scale === 1)).toBe(true);
  });

  test('a simple pop row keeps full chord size at Medium', () => {
    const layout = layoutSheet(parseSheet('| C | F | Gsus4 | G |').song, { title: '', artist: '', notes: '' }, DEFAULT_STYLE, 'a4');
    const fits = layout.pages[0]!.rows[0]!.row.lines[0]!.barFits;
    expect(fits.length === 4 && fits.every((f) => f.scale === 1)).toBe(true);
  });

  test('marks invalid bars and bar starts', () => {
    expect(oneRow('| C | Cmaj8 | C7b9b13 |').map(hasInvalid)).toEqual([false, true, false]);
    expect(oneRow('| C |: F | G :|').map((b, i) => showsStart(b, i))).toEqual([true, true, false]);
  });

  test('finds text offsets', () => {
    const text = '[A]\n| C | Cmaj8 |\n';
    expect(textOffset(text, 2, 7)).toBe(10);
    expect(textOffset(text, 1, 1)).toBe(0);
    expect(textOffset(text, 1, 99)).toBe(3);
    expect(textOffset(text, 9, 1)).toBe(text.length);
  });
});

describe('print area', () => {
  const points = (mm: number) => (mm * 72) / 25.4;

  test("is A4's width and each paper's height inside the margins", () => {
    const tuning = { ...TUNING, marginNormalMM: 14, marginCompactMM: 5 };
    expect(Math.abs(new PageFormat('a4', 'portrait', 'normal', tuning).printWidth - points(182))).toBeLessThan(0.01);
    expect(Math.abs(new PageFormat('a4', 'portrait', 'normal', tuning).printHeight - points(269))).toBeLessThan(0.01);
    expect(Math.abs(new PageFormat('letter', 'portrait', 'normal', tuning).printHeight - points(251.4))).toBeLessThan(0.01);
    expect(Math.abs(new PageFormat('a4', 'portrait', 'compact', tuning).printWidth - points(200))).toBeLessThan(0.01);
  });

  test('guesses Letter for the US, Canada, Mexico and the Philippines, A4 elsewhere', () => {
    expect(['en-US', 'fr-CA', 'es-MX', 'en-PH'].map(likelyPaper)).toEqual(['letter', 'letter', 'letter', 'letter']);
    expect(['en-GB', 'es-ES', 'fr', 'de-DE', undefined].map(likelyPaper)).toEqual(['a4', 'a4', 'a4', 'a4', 'a4']);
  });
});

describe('pages', () => {
  const blocks = (count: number, height: number, gap = 0): SheetBlock[] =>
    Array.from({ length: count }, (_, i) => ({ top: i * (height + gap), bottom: i * (height + gap) + height }));
  const count = (b: SheetBlock[], h: number) => paginate(b, h).pages;

  test('counts one page for an empty or short sheet', () => {
    expect(count([], 100)).toBe(1);
    expect(count(blocks(3, 30), 100)).toBe(1);
    expect(count(blocks(1, 100), 100)).toBe(1);
  });

  test('breaks pages only between blocks', () => {
    expect(count(blocks(3, 40), 100)).toBe(2);
    expect(count(blocks(5, 40), 100)).toBe(3);
  });

  test('drops the space before a block that starts a page', () => {
    expect(count(blocks(4, 40, 20), 100)).toBe(2);
    expect(count(blocks(4, 40, 21), 100)).toBe(4);
  });

  test('keeps the title with the first row', () => {
    const sheet = [{ top: 0, bottom: 30, keepWithNext: true }, ...blocks(2, 60).map((b) => ({ top: b.top + 30, bottom: b.bottom + 30 }))];
    expect(count(sheet, 100)).toBe(2);
    const late = [{ top: 0, bottom: 50 }, { top: 50, bottom: 70, keepWithNext: true }, { top: 70, bottom: 120 }];
    expect(count(late, 100)).toBe(2);
  });

  const sections = (...counts: number[]): SheetBlock[] => {
    const result: SheetBlock[] = [];
    for (const n of counts) {
      for (let r = 0; r < n; r++) {
        const top = result.length * 40;
        result.push({ top, bottom: top + 40, startsSection: r === 0, labelled: true });
      }
    }
    return result;
  };

  test('breaks before a section when the page is at least half full', () => {
    expect(paginate(sections(2, 2), 100)).toEqual({ pages: 2, breaks: [{ block: 2, continued: false }] });
  });

  test('splits a section repeating its label when breaking before it would leave the page under half full', () => {
    expect(paginate(sections(1, 3), 100)).toEqual({ pages: 2, breaks: [{ block: 2, continued: true }] });
    expect(paginate(sections(1, 4), 100).breaks.map((b) => b.block)).toEqual([2, 4]);
    expect(paginate(sections(1, 4), 100, 30).breaks.map((b) => b.block)).toEqual([2, 3, 4]);
  });

  test('repeats no label for an unnamed section', () => {
    const b = sections(1, 3).map((x) => ({ ...x, labelled: false }));
    expect(paginate(b, 100).breaks).toEqual([{ block: 2, continued: false }]);
  });

  test('never separates the title from the first row', () => {
    const b = [{ top: 0, bottom: 30, keepWithNext: true }, ...sections(1, 2).map((x) => ({ ...x, top: x.top + 30, bottom: x.bottom + 30 }))];
    expect(paginate(b, 100).breaks).toEqual([{ block: 2, continued: false }]);
  });
});

describe('fit scale', () => {
  const sheet = (height: number) => {
    const scales: number[] = [];
    return { scales, pagesAt: (s: number) => (scales.push(s), Math.max(1, Math.ceil((height * s) / 90 - 1e-9))) };
  };

  test('only counts the pages of a sheet too long to shrink', () => {
    const s = sheet(250);
    expect(findFitScale(s.pagesAt)).toEqual({ pages: 3, scale: 1, shrunk: false });
    expect(s.scales).toEqual([1, 0.85]);
  });

  test("never goes above the busiest bar's limit", () => {
    expect(findFitScale(sheet(40).pagesAt, 118).scale).toBe(1);
    const busy = sheet(250);
    expect(findFitScale(busy.pagesAt, 85)).toEqual({ pages: 3, scale: 0.85, shrunk: false });
    expect(busy.scales).toEqual([0.85, 0.73]);
    const smallest = sheet(200);
    expect(findFitScale(smallest.pagesAt, 60)).toEqual({ pages: 2, scale: 0.6, shrunk: false });
    expect(smallest.scales).toEqual([0.6]);
  });

  test('shrinks onto one page down to 85% only', () => {
    expect(findFitScale(sheet(80).pagesAt)).toEqual({ pages: 1, scale: 1, shrunk: false });
    expect(findFitScale(sheet(100).pagesAt)).toEqual({ pages: 1, scale: 0.9, shrunk: true });
    expect(findFitScale(sheet(110).pagesAt)).toEqual({ pages: 2, scale: 1, shrunk: false });
    expect(findFitScale(sheet(120).pagesAt, 80)).toEqual({ pages: 1, scale: 0.75, shrunk: true });
  });

  test('the Fit to 1 Page setting controls the shrink floor', () => {
    expect(findFitScale(sheet(100).pagesAt, 100, 100)).toEqual({ pages: 2, scale: 1, shrunk: false });
    expect(findFitScale(sheet(110).pagesAt, 100, 85)).toEqual({ pages: 2, scale: 1, shrunk: false });
    expect(findFitScale(sheet(110).pagesAt, 100, 80)).toEqual({ pages: 1, scale: 0.81, shrunk: true });
    expect(DEFAULT_STYLE.fitToOnePage).toBe('to85');
  });

  test('says how long the printed sheet is', () => {
    expect(lengthText({ pages: 1, scale: 1, shrunk: false })).toBe('Prints on 1 page');
    expect(lengthText({ pages: 3, scale: 1, shrunk: false })).toBe('About 3 pages');
    expect(lengthText({ pages: 1, scale: 0.85, shrunk: false })).toBe('Prints on 1 page at 85%');
    expect(lengthText({ pages: 2, scale: 0.7, shrunk: false })).toBe('About 2 pages at 70%');
    expect(lengthText({ pages: 1, scale: 0.9, shrunk: true })).toBe('Shrunk to 1 page at 90%');
  });
});

describe('syntax guide', () => {
  test('examples parse', () => {
    for (const rule of SYNTAX_RULES) {
      if (!rule.example) continue;
      const result = parseSheet(rule.example);
      expect(result.song.sections.length, rule.id).toBeGreaterThan(0);
      if (!['mistakes', 'notes', 'sections'].includes(rule.id)) expect(result.issues, rule.id).toEqual([]);
    }
  });

  test('search finds by title, syntax and keywords', () => {
    expect(searchSyntax('').length).toBe(SYNTAX_RULES.length);
    expect(searchSyntax('   ').length).toBe(SYNTAX_RULES.length);
    expect(searchSyntax('|:').map((r) => r.id)).toEqual(['repeats', 'endings']);
    expect(searchSyntax('capo').map((r) => r.id)).toEqual(['header']);
    expect(searchSyntax('diminished').map((r) => r.id)).toEqual(['chords']);
    expect(searchSyntax('roman numeral').map((r) => r.id)).toEqual(['header', 'fitting']);
    expect(searchSyntax('nonexistent-xyz')).toEqual([]);
  });
});
