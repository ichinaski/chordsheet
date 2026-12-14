// Ported from Holst's SheetChordDisplayTests.swift.

import { describe, expect, test } from 'vitest';
import { ChordDisplay, PLAIN_DISPLAY, itemText, plainParts, workingKey, type ChordDisplayOptions, type ChordParts } from '../src/model/display';
import { keyName, type MusicalKey } from '../src/model/music';
import { parseSheet } from '../src/model/parser';
import { barItems } from '../src/model/sheet';
import { cleanOverrides, type SheetMajorSeventh, type SheetMinor } from '../src/model/style';

const FLAT = '♭';
const SHARP = '♯';
const DELTA = 'Δ';
const MINUS = '−';
const DIM = '°';
const C_MAJOR: MusicalKey = { tonic: 0, mode: 'major' };
const A_MINOR: MusicalKey = { tonic: 9, mode: 'minor' };

const display = (o: Partial<ChordDisplayOptions> = {}) => new ChordDisplay({ ...PLAIN_DISPLAY, ...o });
const items = (text: string) => parseSheet(text).song.sections.flatMap((s) => s.rows.flatMap((r) => r.bars.flatMap(barItems)));
const shown = (text: string, d: ChordDisplay) => items(text).map((i) => d.text(i));
const parts = (base: string, raised = '', bass = '', rest: Partial<ChordParts> = {}): ChordParts => ({ base, accidental: '', quality: '', raised, bass, ...rest });

interface RomanOptions {
  key?: MusicalKey;
  major?: SheetMajorSeventh;
  minor?: SheetMinor;
  transpose?: number;
}
const numbered = (text: string, o: RomanOptions = {}) =>
  display({ transpose: o.transpose ?? 0, chordsAs: 'roman', key: o.key ?? C_MAJOR, majorSeventh: o.major ?? 'maj7', minor: o.minor ?? 'm' }).parts(items(`| ${text} |`)[0]!);
const roman = (text: string, o: RomanOptions = {}) => plainParts(numbered(text, o));
const spelled = (text: string, major: SheetMajorSeventh = 'maj7', minor: SheetMinor = 'm') => shown(`| ${text} |`, display({ majorSeventh: major, minor }))[0];

describe('chord display', () => {
  test('a transposed sheet without a song key spells in one key', () => {
    const verse = parseSheet('| C | Am | Dm7 | G7 |\n| F | G | C | C |').song;
    const key = workingKey(verse);
    expect(key).toEqual(C_MAJOR);
    expect(shown('| C | Am | Dm7 | G7 |', display({ transpose: 1, key }))).toEqual([`D${FLAT}`, `B${FLAT}m`, `E${FLAT}m7`, `A${FLAT}7`]);
    expect(shown('| Am | Em | F | C G |', display({ transpose: 4, key }))).toEqual([`C${SHARP}m`, `G${SHARP}m`, 'A', 'E', 'B']);
  });

  test('reads basses with two accidentals', () => {
    const d = display({ transpose: 2 });
    expect(d.transform(`C${DIM}7/B${FLAT}${FLAT}`)).toBe(`D${DIM}7/B`);
    expect(d.transform(`B${FLAT}m7${FLAT}5/E`)).toBe(`Cm7${FLAT}5/F${SHARP}`);
  });

  test('shows the text as typed without transpose or numbers', () => {
    expect(shown('| Bbmaj7 | A#m7 |', display())).toEqual([`B${FLAT}maj7`, `A${SHARP}m7`]);
  });

  test('letters raise numbers and alterations', () => {
    const drawn = (text: string, major: SheetMajorSeventh = 'maj7', minor: SheetMinor = 'm') => display({ majorSeventh: major, minor }).parts(items(`| ${text} |`)[0]!);
    expect(drawn('C')).toEqual(parts('C'));
    expect(drawn('F#m7b5')).toEqual(parts('F', `7${FLAT}5`, '', { accidental: SHARP, quality: 'm' }));
    expect(drawn('Cmaj7')).toEqual(parts('C', 'maj7'));
    expect(drawn('Cmaj7', 'delta')).toEqual(parts('C', `${DELTA}7`));
    expect(drawn('Cm7', 'maj7', 'minus')).toEqual(parts('C', '7', '', { quality: MINUS }));
    expect(drawn('Bo7')).toEqual(parts('B', '7', '', { quality: DIM }));
    expect(drawn('G7sus4')).toEqual(parts('G', '7sus4'));
    expect(drawn('Bbm/Ab')).toEqual(parts('B', '', `/A${FLAT}`, { accidental: FLAT, quality: 'm' }));
    expect(drawn('C7(#5,#9)').raised).toBe(`7(${SHARP}5,${SHARP}9)`);
    expect(drawn('Caug')).toEqual(parts('C', '', '', { quality: 'aug' }));
    expect(numbered('Caug').raised).toBe('aug');
  });

  test('spells major sevenths', () => {
    expect(spelled('Cmaj7', 'delta')).toBe(`C${DELTA}7`);
    expect(spelled('Cmaj7', 'capitalM')).toBe('CM7');
    expect(spelled('Cmaj9', 'delta')).toBe(`C${DELTA}9`);
    expect(spelled('Cmaj9', 'capitalM')).toBe('CM9');
    expect(spelled('C^', 'delta')).toBe(`C${DELTA}7`);
    expect(spelled('CM7')).toBe('Cmaj7');
    expect(spelled('Bbmaj7/D', 'capitalM')).toBe(`B${FLAT}M7/D`);
    expect(spelled('C7')).toBe('C7');
  });

  test('spells minors', () => {
    expect(spelled('Cm7', 'maj7', 'minus')).toBe(`C${MINUS}7`);
    expect(spelled('Cm7', 'maj7', 'mi')).toBe('Cmi7');
    expect(spelled('Cm', 'maj7', 'mi')).toBe('Cmi');
    expect(spelled('Cmi', 'maj7', 'minus')).toBe(`C${MINUS}`);
    expect(spelled('Am9/E', 'maj7', 'minus')).toBe(`A${MINUS}9/E`);
    expect(spelled('Cm7b5', 'maj7', 'minus')).toBe(`C${MINUS}7${FLAT}5`);
    expect(spelled('Cmaj7', 'maj7', 'minus')).toBe('Cmaj7');
  });

  test('spells minor major sevenths', () => {
    expect(spelled('CmMaj7')).toBe('Cm(maj7)');
    expect(spelled('CmMaj7', 'delta', 'minus')).toBe(`C${MINUS}${DELTA}7`);
    expect(spelled('CmMaj7', 'delta')).toBe(`Cm${DELTA}7`);
    expect(spelled('CmMaj7', 'capitalM')).toBe('CmM7');
    expect(spelled('CmMaj9', 'delta', 'mi')).toBe(`Cmi${DELTA}9`);
  });

  test('Roman numerals count from the key', () => {
    expect(roman('C')).toBe('I');
    expect(roman('Cmaj7')).toBe('Imaj7');
    expect(roman('Cmaj7', { major: 'delta' })).toBe(`I${DELTA}7`);
    expect(roman('Dm7')).toBe('ii7');
    expect(roman('G7')).toBe('V7');
    expect(roman('Bb')).toBe(`${FLAT}VII`);
    expect(roman('Bm7b5')).toBe(`vii7${FLAT}5`);
    expect(roman('Bdim7')).toBe(`vii${DIM}7`);
    expect(roman('F#m7b5')).toBe(`${SHARP}iv7${FLAT}5`);
    expect(roman('Ebmaj7')).toBe(`${FLAT}IIImaj7`);
    expect(roman('Gb7')).toBe(`${FLAT}V7`);
    expect(roman('F#7')).toBe(`${SHARP}IV7`);
    expect(roman('C#dim7')).toBe(`${SHARP}i${DIM}7`);
    expect(roman('D#dim7')).toBe(`${SHARP}ii${DIM}7`);
    expect(roman('G#dim7')).toBe(`${SHARP}v${DIM}7`);
    expect(roman('C/Gb')).toBe(`I/${FLAT}V`);
    expect(roman('Gb7', { transpose: 2 })).toBe(`${FLAT}V7`);
    expect(roman('G7/B')).toBe('V7/VII');
    expect(roman('C/E')).toBe('I/III');
    expect(roman('Am', { minor: 'minus' })).toBe('vi');
    expect(numbered('Dm7')).toEqual(parts('ii', '7'));
    expect(numbered('G7sus4')).toEqual(parts('V', '7sus4'));
    expect(numbered('D7b9', { key: { tonic: 7, mode: 'major' } })).toEqual(parts('V', `7${FLAT}9`));
    expect(numbered('C/E')).toEqual(parts('I', '', '/III'));
  });

  test('minor keys count from the minor tonic', () => {
    expect(roman('Am7', { key: A_MINOR })).toBe('i7');
    expect(roman('Dm7', { key: A_MINOR })).toBe('iv7');
    expect(roman('E7', { key: A_MINOR })).toBe('V7');
    expect(roman('C', { key: A_MINOR })).toBe('III');
    expect(roman('F', { key: A_MINOR })).toBe('VI');
    expect(roman('G', { key: A_MINOR })).toBe('VII');
    expect(roman('G#dim7', { key: A_MINOR })).toBe(`${SHARP}vii${DIM}7`);
    expect(roman('Bb', { key: A_MINOR })).toBe(`${FLAT}II`);
    expect(roman('Am', { key: A_MINOR, transpose: 3 })).toBe('i');
    expect(roman('G', { key: A_MINOR, transpose: -4 })).toBe('VII');
  });

  test('minor Roman numerals are always lower case', () => {
    expect(roman('Dm7')).toBe('ii7');
    expect(roman('Dm7', { minor: 'minus' })).toBe('ii7');
    expect(roman('Bm7b5')).toBe(`vii7${FLAT}5`);
    expect(roman('Bdim')).toBe(`vii${DIM}`);
    expect(roman('Ebm')).toBe(`${FLAT}iii`);
    expect(roman('Am/E')).toBe('vi/III');
    expect(roman('C')).toBe('I');
    expect(roman('G7')).toBe('V7');
    expect(roman('Cmaj7')).toBe('Imaj7');
    expect(roman('Am7', { key: A_MINOR })).toBe('i7');
    expect(roman('Dm7', { key: A_MINOR })).toBe('iv7');
  });

  test('Roman without a key is letters', () => {
    expect(shown('| G7 | Em |', display({ chordsAs: 'roman' }))).toEqual(['G7', 'Em']);
  });

  test('transposing keeps the numerals', () => {
    expect(roman('G7', { transpose: 2 })).toBe(roman('G7'));
    expect(roman('Em', { transpose: -5 })).toBe('iii');
    expect(roman('Dm7', { transpose: 5 })).toBe('ii7');
  });

  test('older "numbers" reads as roman', () => {
    expect(cleanOverrides({ chordsAs: 'numbers' })).toEqual({ chordsAs: 'roman' });
    expect(cleanOverrides({ chordsAs: 'roman' })).toEqual({ chordsAs: 'roman' });
  });

  test('a spelling setting alone keeps the typed notes', () => {
    const f: MusicalKey = { tonic: 5, mode: 'major' };
    const g: MusicalKey = { tonic: 7, mode: 'major' };
    expect(shown('| A#m7 | Gb |', display({ key: f, minor: 'minus' }))).toEqual([`A${SHARP}${MINUS}7`, `G${FLAT}`]);
    expect(shown('| Gb | A#/Db |', display({ key: g, majorSeventh: 'delta' }))).toEqual([`G${FLAT}`, `A${SHARP}/D${FLAT}`]);
    expect(shown('| A#m7 |', display({ transpose: 2, key: f, minor: 'minus' }))).toEqual([`C${MINUS}7`]);
  });

  test('the text is never changed', () => {
    const item = items('| Cmaj7 | Cm7 |')[0]!;
    const d = display({ chordsAs: 'roman', key: { tonic: 7, mode: 'major' }, majorSeventh: 'delta', minor: 'minus' });
    expect(d.text(item)).not.toBe(item.text);
    expect(item.text).toBe('Cmaj7');
    expect(itemText(item)).toBe('Cmaj7');
  });
});

describe('key spelling', () => {
  test('transposed chords spell by the key', () => {
    // Holst's KeySpellingTests, through the display: borrowed chords use flats in C major.
    expect(shown('| A# | G# | D# |', display({ transpose: 0, key: C_MAJOR, chordsAs: 'letters' }))).toEqual([`A${SHARP}`, `G${SHARP}`, `D${SHARP}`]);
    expect(shown('| A | G | D |', display({ transpose: 1, key: { tonic: 11, mode: 'major' } }))).toEqual([`B${FLAT}`, `A${FLAT}`, `E${FLAT}`]);
    // Leading tones use sharps in minor keys.
    expect(shown('| C7/E |', display({ transpose: 2, key: { tonic: 5, mode: 'minor' } }))).toEqual([`D7/F${SHARP}`]);
    expect(shown('| Gbdim | D7/Gb |', display({ transpose: 2, key: { tonic: 7, mode: 'minor' } }))).toEqual([`G${SHARP}${DIM}`, `E7/G${SHARP}`]);
    // Sharp keys spell their scale.
    expect(shown('| Cm7 | Ddim |', display({ transpose: 1, key: { tonic: 3, mode: 'major' } }))).toEqual([`C${SHARP}m7`, `D${SHARP}${DIM}`]);
    expect(keyName({ tonic: 6, mode: 'major' })).toBe(`G${FLAT} major`);
  });
});
