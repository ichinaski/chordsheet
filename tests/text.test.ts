/// <reference types="node" />
// Ported from Holst's SheetDetailsTests.swift and SheetStyleTests.swift (the parts that exist in the browser),
// plus the link format shared with Harmonics.

import { describe, expect, test } from 'vitest';
import { headerRow, ARTIST_EM, HEADER_LINE_RATIO, TITLE_EM } from '../src/model/header';
import { keyName, parseKey } from '../src/model/music';
import { parseSheet } from '../src/model/parser';
import { buildHash, decodeText, encodeText, encodeTextPlain, parseHash } from '../src/model/share';
import {
  DEFAULT_STYLE,
  SETTING_NAMES,
  SETTING_OPTIONS,
  cleanOverrides,
  clearOverride,
  differing,
  resolveStyle,
  setOverride,
} from '../src/model/style';
import { composeSheetText, fileName, fileStem, finishedLines, isExtraHeaderLine, pageFileName, readAnyHeaderLine, splitSheetText, takeHeader } from '../src/model/text';

describe('detail values', () => {
  test('reads keys', () => {
    const key = (text: string) => {
      const k = parseKey(text);
      return k ? keyName(k) : null;
    };
    expect(key('G')).toBe('G major');
    expect(key(' g ')).toBe('G major');
    expect(key('Bbm')).toBe('B♭ minor');
    expect(key('F# minor')).toBe('F♯ minor');
    expect(key('F♯  Minor')).toBe('F♯ minor');
    expect(key('E♭ major')).toBe('E♭ major');
    expect(key('Bb')).toBe('B♭ major');
    expect(key('bb')).toBe('B♭ major');
    expect(key('b')).toBe('B major');
    expect(key('Am')).toBe('A minor');
    expect(key('AM')).toBe('A major');
    expect(key('H')).toBeNull();
    expect(key('G lydian')).toBeNull();
    expect(key('')).toBeNull();
    expect(key('sol')).toBeNull();
  });
});

describe('header lines', () => {
  test('reads each form', () => {
    expect(readAnyHeaderLine('Title: So What')).toEqual({ type: 'title', value: 'So What' });
    expect(readAnyHeaderLine('Notes: Live in Paris · Capo 2')).toEqual({ type: 'notes', value: 'Live in Paris · Capo 2' });
    expect(readAnyHeaderLine('  NOTES :  Fast swing ')).toEqual({ type: 'notes', value: 'Fast swing' });
    expect(readAnyHeaderLine('  KEY :  Bbm ')).toEqual({ type: 'key', value: { tonic: 10, mode: 'minor' } });
    expect(readAnyHeaderLine('key:F# minor')).toEqual({ type: 'key', value: { tonic: 6, mode: 'minor' } });
    expect(readAnyHeaderLine('Key: sol')).toEqual({ type: 'unreadable', label: 'Key', value: 'sol' });
    expect(readAnyHeaderLine('Notes:')).toEqual({ type: 'notes', value: '' });
    expect(readAnyHeaderLine('Key:  ')).toEqual({ type: 'unreadable', label: 'Key', value: '' });
    for (const line of ['Subtitle: Live', 'Tempo: 120', 'Time: 6/8', 'Time signature: 3/4', 'Capo: 2', '| C | G |', 'Keys are fun', 'Timex: 4']) {
      expect(readAnyHeaderLine(line), line).toBeNull();
    }
  });

  test('takes notes and key with title and artist', () => {
    const taken = takeHeader('Title: So What\nArtist: Miles Davis\nNotes: Kind of Blue\nKey: Dm\n\n[A]\n| Dm7 |');
    expect(taken?.details).toEqual({ title: 'So What', artist: 'Miles Davis', notes: 'Kind of Blue', key: { tonic: 2, mode: 'minor' } });
    expect(taken?.body).toBe('[A]\n| Dm7 |');
  });

  test('old detail lines stay in the text', () => {
    const taken = takeHeader('Title: X\nTempo: 120\nKey: G\n| C |');
    expect(taken?.details).toEqual({ title: 'X' });
    expect(taken?.body).toBe('Tempo: 120\nKey: G\n| C |');
    expect(takeHeader('Tempo: 120\n| C |')).toBeNull();
  });

  test('a typed line waits for its line break', () => {
    expect(takeHeader('Key: G')).toBeNull();
    expect(takeHeader('Key: G\n')?.details.key).toEqual({ tonic: 7, mode: 'major' });
  });

  test('an unreadable value stays in the text and ends the header', () => {
    expect(takeHeader('Key: sol\n| C |')).toBeNull();
    const taken = takeHeader('Title: X\nKey: fast\nNotes: Slow\n| C |');
    expect(taken?.details).toEqual({ title: 'X' });
    expect(taken?.body).toBe('Key: fast\nNotes: Slow\n| C |');
    expect(parseSheet(taken!.body).issues.length).toBeGreaterThan(0);
  });

  test('a pasted whole song fills every field', () => {
    const taken = takeHeader('Title: A\r\nKey: C\r\nNotes: Ballad\r\n\r\n| C |\r\n');
    expect(taken?.details.title).toBe('A');
    expect(keyName(taken!.details.key!)).toBe('C major');
    expect(taken?.details.notes).toBe('Ballad');
    expect(taken?.body).toBe('| C |\n');
  });

  test('the old title and artist form stays as it was', () => {
    const old = takeHeader('Title: So What\nKey: C\n| Dm7 |');
    expect(old?.details.title).toBe('So What');
    expect(old?.body).toBe('| Dm7 |');
    expect(takeHeader('| C |\nTitle: X\n')).toBeNull();
  });

  test('a line is finished only by an edit that ends it', () => {
    expect(finishedLines('Key: \n| C |', 'Key: B\n| C |')).toBe(0);
    expect(finishedLines('Key: B\n| C |', 'Key: Bb\n| C |')).toBe(0);
    expect(finishedLines('Notes: Fa\n| C |', 'Notes: Fas\n| C |')).toBe(0);
    expect(finishedLines('Key: G', 'Key: G\n')).toBe(1);
    expect(finishedLines('Key: G\n| C |', 'Key: G\n\n| C |')).toBe(2);
    expect(finishedLines('', 'Title: A\nKey: C\n| C |')).toBe(2);
    expect(finishedLines('', 'Title: A\r\nKey: C\r\n')).toBe(2);
    expect(finishedLines('x', 'x')).toBe(0);
    expect(finishedLines('Key: G\n', 'Key: G')).toBe(0);
  });

  test('typing above existing text takes nothing until Return', () => {
    const taken = (prev: string, next: string) => {
      const n = finishedLines(prev, next);
      return n > 0 ? takeHeader(next, n) : null;
    };
    expect(taken('Key: \n| C |', 'Key: B\n| C |')).toBeNull();
    expect(taken('Key: B\n| C |', 'Key: Bb\n| C |')).toBeNull();
    expect(taken('Key: Bb\n| C |', 'Key: Bb\n\n| C |')?.details.key).toEqual({ tonic: 10, mode: 'major' });
    expect(taken('Notes: Fast\n| C |', 'Notes: Fast swing\n| C |')).toBeNull();
    const all = takeHeader('Notes: Fast swing\n\n| C |', 1);
    expect(all?.details.notes).toBe('Fast swing');
    expect(all?.body).toBe('| C |');
  });

  test('takes the last line only when all are finished', () => {
    expect(keyName(takeHeader('Key: G', Number.MAX_SAFE_INTEGER)!.details.key!)).toBe('G major');
    expect(takeHeader('Key: G', Number.MAX_SAFE_INTEGER)?.body).toBe('');
    expect(takeHeader('Title: A\nKey: G\n| C |', 1)?.details.key).toBeUndefined();
  });

  test('names files', () => {
    expect(pageFileName('autumn-leaves', 1, 1)).toBe('autumn-leaves.png');
    expect(pageFileName('autumn-leaves', 2, 3)).toBe('autumn-leaves – Page 2.png');
    expect(fileStem('Autumn Leaves')).toBe('autumn-leaves');
    expect(fileStem('Café Olé!')).toBe('cafe-ole');
    expect(fileStem('  ')).toBe('sheet');
    expect(fileName('So What', 'txt')).toBe('so-what.txt');
  });

  test('composes and splits the full text', () => {
    const text = composeSheetText({ title: 'Blue Bossa', artist: 'Kenny Dorham', notes: 'Medium', key: { tonic: 0, mode: 'minor' } }, '| Cm7 |');
    expect(text).toBe('Title: Blue Bossa\nArtist: Kenny Dorham\nNotes: Medium\nKey: Cm\n\n| Cm7 |');
    expect(splitSheetText(text)).toEqual({ details: { title: 'Blue Bossa', artist: 'Kenny Dorham', notes: 'Medium', key: { tonic: 0, mode: 'minor' } }, body: '| Cm7 |' });
    expect(composeSheetText({ title: '', artist: '', notes: '', key: null }, '| C |')).toBe('| C |');
  });

  test('drops header lines it has no field for', () => {
    expect(splitSheetText('Title: Song\nTempo: 120\nCapo: 2\nKey: G\n\n| C |')).toEqual({ details: { title: 'Song', key: { tonic: 7, mode: 'major' } }, body: '| C |' });
    expect(splitSheetText('Time-Signature: 6/8\n| C |')).toEqual({ details: {}, body: '| C |' });
    for (const line of ['Intro: C G Am F', 'Pre-Chorus: F G', 'C :| x2', 'Verse 1:', 'Coda:', 'Tempo:', 'Time signature: 3/4']) {
      expect(isExtraHeaderLine(line), line).toBe(false);
    }
    // Only at the top: further down they stay, and the parser marks them.
    expect(splitSheetText('Title: Song\n| C |\nTempo: 120').body).toBe('| C |\nTempo: 120');
    expect(splitSheetText('Intro: C G\nTempo: 120').body).toBe('Intro: C G\nTempo: 120');
  });
});

describe('header row', () => {
  const texts = (title: string, artist: string, notes: string) => headerRow({ title, artist, notes }, 80)?.items.map((i) => i.text) ?? [];

  test('prints artist, title and notes in one row', () => {
    expect(texts('Harbour Lights', 'The Band', 'Live · Capo 2')).toEqual(['The Band', 'Harbour Lights', 'Live · Capo 2']);
    expect(texts('Harbour Lights', 'The Band', '')).toEqual(['The Band', 'Harbour Lights']);
    expect(texts('Harbour Lights', 'The Band', '  ')).toEqual(['The Band', 'Harbour Lights']);
  });

  test('height is one row, and zero without any', () => {
    const height = (title: string, artist: string, notes = '') => headerRow({ title, artist, notes }, 1000)?.heightEm ?? 0;
    expect(height('', '')).toBe(0);
    expect(Math.abs(height('T', 'A') - TITLE_EM * HEADER_LINE_RATIO)).toBeLessThan(1e-9);
    expect(height('T', 'A', 'N')).toBe(height('T', 'A'));
    expect(height('', 'A')).toBe(ARTIST_EM * HEADER_LINE_RATIO);
  });
});

describe('style', () => {
  test('minor labels show no seventh', () => {
    expect(SETTING_OPTIONS.minor.map((o) => o.label)).toEqual(['Cm', 'Cmi', 'C−']);
  });

  test('shipped defaults', () => {
    const s = DEFAULT_STYLE;
    expect([s.paper, s.orientation, s.fontSize, s.pageNumbers, s.layout]).toEqual(['automatic', 'portrait', 'medium', true, 'normal']);
    expect([s.showsTitle, s.showsArtist, s.showsNotes]).toEqual([true, true, true]);
    expect([s.majorSeventh, s.minor, s.chordsAs]).toEqual(['maj7', 'm', 'letters']);
    expect(SETTING_OPTIONS.layout.map((o) => o.label)).toEqual(['Normal', 'Compact']);
    expect(SETTING_OPTIONS.fontSize.map((o) => o.label)).toEqual(['Small', 'Medium', 'Large', 'Extra Large']);
    expect([SETTING_NAMES.showsNotes, SETTING_NAMES.layout]).toEqual(['Show notes', 'Margins']);
  });

  test('the sheet wins over the user, who wins over shipped', () => {
    const style = resolveStyle({ paper: 'a4', fontSize: 'large' }, { paper: 'letter', showsNotes: false });
    expect([style.paper, style.fontSize, style.showsNotes, style.minor]).toEqual(['letter', 'large', false, 'm']);
  });

  test('layout and Show Notes layer like every setting', () => {
    const user = { layout: 'compact', showsNotes: false } as const;
    expect(resolveStyle(user, {}).layout).toBe('compact');
    expect(resolveStyle(user, { layout: 'normal', showsNotes: true }).layout).toBe('normal');
    let sheet = setOverride({}, user, 'layout', 'normal', false);
    expect(sheet).toEqual({ layout: 'normal' });
    sheet = clearOverride(sheet, 'layout');
    expect(sheet).toEqual({});
  });

  test('a choice that changes nothing stores nothing', () => {
    expect(setOverride({}, {}, 'paper', 'automatic', false)).toEqual({});
    expect(setOverride({}, { paper: 'a4' }, 'paper', 'a4', false)).toEqual({});
    expect(setOverride({ paper: 'letter' }, { paper: 'a4' }, 'paper', 'a4', false)).toEqual({ paper: 'a4' });
  });

  test('unknown keys and values follow the defaults', () => {
    expect(cleanOverrides({ fontSize: 'huge', font: 'Futura', layout: 'tight', minor: 'mi', futureSetting: [1, 2] })).toEqual({ minor: 'mi' });
    expect(cleanOverrides({ fitPages: 1, showsCapo: false, minor: 'mi', showsSubtitle: false })).toEqual({ minor: 'mi' });
    expect(cleanOverrides(null)).toEqual({});
    expect(cleanOverrides('x')).toEqual({});
  });

  test('page numbers read their old values', () => {
    const read = (value: unknown) => cleanOverrides({ pageNumbers: value }).pageNumbers;
    expect(read('never')).toBe(false);
    expect(read('automatic')).toBe(true);
    expect(read('always')).toBe(true);
    expect(read(false)).toBe(false);
    expect(read('true')).toBe(true);
    expect(read('whenever')).toBe(true);
  });

  test('differing keeps only what differs from the layers below', () => {
    expect(differing({ chordsAs: 'roman', minor: 'm' }, DEFAULT_STYLE)).toEqual({ chordsAs: 'roman' });
    expect(differing({ chordsAs: 'roman' }, resolveStyle({ chordsAs: 'roman' }, {}))).toEqual({});
  });
});

describe('link', () => {
  const text = 'Title: Autumn Leaves\n\n[A]\n|: Cm7 | F7 | B♭maj7 :|\n"Fine — été"';

  test('round-trips compressed and plain', async () => {
    const compressed = await encodeText(text);
    expect(compressed.startsWith('1.')).toBe(true);
    expect(await decodeText(compressed)).toEqual({ ok: true, text });
    const plain = encodeTextPlain(text);
    expect(plain.startsWith('0.')).toBe(true);
    expect(await decodeText(plain)).toEqual({ ok: true, text });
    expect(/^[01]\.[A-Za-z0-9_-]*$/.test(compressed)).toBe(true);
  });

  test('a damaged link gives an error, never throws', async () => {
    expect((await decodeText('2.abc')).ok).toBe(false);
    expect((await decodeText('nodot')).ok).toBe(false);
    expect((await decodeText('1.!!!')).ok).toBe(false);
    expect((await decodeText('1.AAAA')).ok).toBe(false);
    expect((await decodeText('0.' + Buffer.from([0xff, 0xfe]).toString('base64url'))).ok).toBe(false);
  });

  test('reads Harmonics links', async () => {
    // As Harmonics wrote it: `#/sheet?s=…`.
    const link = parseHash(`#/sheet?s=${encodeTextPlain('| C | G |')}`);
    expect(await decodeText(link.data!)).toEqual({ ok: true, text: '| C | G |' });
    expect(parseHash('#/sheet').data).toBeNull();
    expect(parseHash('').data).toBeNull();
  });

  test('carries transpose and style', () => {
    const hash = buildHash('0.QQ', -3, { chordsAs: 'roman', minor: 'minus', pageNumbers: false });
    expect(hash).toBe('#s=0.QQ&t=-3&style=pageNumbers:false,minor:minus,chordsAs:roman');
    expect(parseHash(hash)).toEqual({ data: '0.QQ', transpose: -3, style: { chordsAs: 'roman', minor: 'minus', pageNumbers: false } });
    expect(buildHash('0.QQ', 0, {})).toBe('#s=0.QQ');
    expect(parseHash('#s=0.QQ&t=99&style=paper:huge').transpose).toBe(11);
    expect(parseHash('#s=0.QQ&t=abc').transpose).toBe(0);
    expect(parseHash('#s=0.QQ&style=paper:huge').style).toEqual({});
  });
});
