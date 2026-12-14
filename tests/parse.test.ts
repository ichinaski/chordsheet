// Ported from Holst's SheetParseTests.swift. Where Holst compares `chord.symbol(ascii: true)` (the chord
// table's spelling), these compare the item's display name in ASCII, the name the sheet prints.

import { describe, expect, test } from 'vitest';
import { itemText } from '../src/model/display';
import { LYRIC_LINE_MESSAGE, parseSheet } from '../src/model/parser';
import { barItems, formatIssue, type Bar } from '../src/model/sheet';

const ascii = (s: string) => s.replace(/♭/g, 'b').replace(/♯/g, '#');

export function content(bar: Bar): string {
  switch (bar.content.type) {
    case 'empty':
      return '';
    case 'repeatPrevious':
      return '%';
    case 'items': {
      const items = bar.content.items;
      const withBeats = items.some((i) => i.beats > 1);
      return items
        .map((item) => {
          const k = item.kind;
          const text = k.type === 'chord' ? ascii(k.name) : k.type === 'noChord' ? 'N.C.' : k.type === 'continuation' ? '/' : `!${item.text}`;
          return withBeats ? `${text}:${item.beats}` : text;
        })
        .join(' ');
    }
  }
}

const rows = (text: string) => parseSheet(text).song.sections.flatMap((s) => s.rows);
const bars = (text: string) => rows(text).map((r) => r.bars.map(content));
const allBars = (text: string) => rows(text).flatMap((r) => r.bars);
const lines = (text: string) => allBars(text).map((b) => [b.start, b.end]);
const issues = (text: string) => parseSheet(text).issues.map(formatIssue);
const issueList = (text: string) => parseSheet(text).issues;
const endingNumbers = (text: string) => allBars(text).map((b) => b.ending?.numbers[0] ?? null);
const ending = (numbers: number[], label: string, isStart: boolean, isEnd: boolean) => ({ numbers, label, isStart, isEnd });

export const AUTUMN_LEAVES = `Title: Autumn Leaves
Artist: Joseph Kosma

[A]
|: Cm7 | F7 | Bbmaj7 | Ebmaj7 |
| Am7b5 | D7 | 1. Gm | % :|
| 2. Gm | Gm ||

[B]
| Am7b5 | D7 | Gm | % |
| Cm7 F7 | Bbmaj7 | Am7b5 D7 | Gm |
"Solos over AAB, then head out"

[Outro]
C Am F G`;

describe('example song', () => {
  const result = parseSheet(AUTUMN_LEAVES);

  test('reads header, sections and rows with no issues', () => {
    expect(result.issues).toEqual([]);
    expect(result.song.title).toBe('Autumn Leaves');
    expect(result.song.artist).toBe('Joseph Kosma');
    expect(result.song.sections.map((s) => `${s.name ?? '-'} ${s.line ?? 0} ${s.rows.length}`)).toEqual(['A 4 3', 'B 9 2', 'Outro 14 1']);
    expect(bars(AUTUMN_LEAVES)).toEqual([
      ['Cm7', 'F7', 'Bbmaj7', 'Ebmaj7'],
      ['Am7b5', 'D7', 'Gm', '%'],
      ['Gm', 'Gm'],
      ['Am7b5', 'D7', 'Gm', '%'],
      ['Cm7 F7', 'Bbmaj7', 'Am7b5 D7', 'Gm'],
      ['C', 'Am', 'F', 'G'],
    ]);
  });

  test('keeps bar lines, repeat endings and notes', () => {
    const [a, b, outro] = result.song.sections;
    expect(a!.rows[0]!.bars[0]!.start).toBe('repeatStart');
    expect(a!.rows[1]!.bars[3]!.end).toBe('repeatEnd');
    expect(a!.rows[1]!.bars.map((x) => x.ending)).toEqual([null, null, ending([1], '1.', true, false), ending([1], '1.', false, true)]);
    expect(a!.rows[2]!.bars.map((x) => x.ending)).toEqual([ending([2], '2.', true, false), ending([2], '2.', false, true)]);
    expect(a!.rows[2]!.bars[1]!.end).toBe('double');
    expect(b!.rows[1]!.notes).toEqual([{ text: 'Solos over AAB, then head out', fromTextLine: false }]);
    expect(outro!.rows[0]!.bars.map((x) => x.end)).toEqual(['single', 'single', 'single', 'final']);
  });

  test('keeps chord spellings as typed', () => {
    const item = barItems(result.song.sections[0]!.rows[0]!.bars[2]!)[0]!;
    expect(item.text).toBe('Bbmaj7');
    expect(item.span).toEqual({ line: 5, column: 15, length: 6 });
    expect(itemText(item)).toBe('B♭maj7');
  });
});

describe('header and sections', () => {
  test('reads title and artist in any case', () => {
    const song = parseSheet('\n  title : So What\nARTIST: Miles Davis\n| Dm7 |').song;
    expect([song.title, song.artist]).toEqual(['So What', 'Miles Davis']);
    expect(parseSheet('| C |').song.title).toBe('');
  });

  test('flags header lines below the song', () => {
    expect(issues('| C |\nTitle: Late')).toEqual(['Line 2: header line "Title:" should be at the top']);
    expect(parseSheet('| C |\nTitle: Late').song.title).toBe('');
  });

  test('rows before the first section are unnamed', () => {
    const song = parseSheet('C G\n[Verse]\nAm F').song;
    expect(song.sections.map((s) => s.name)).toEqual([null, 'Verse']);
    expect(song.sections[0]!.line).toBeNull();
  });

  test('keeps empty sections and warns about an empty name', () => {
    const song = parseSheet('[Intro]\n[]\n| C |').song;
    expect(song.sections.map((s) => `${s.name ?? 'nil'} ${s.rows.length}`)).toEqual(['Intro 0', 'nil 1']);
    const found = issueList('[]\n| C |');
    expect(found.length).toBe(1);
    expect([found[0]!.severity, found[0]!.line, found[0]!.message]).toEqual(['warning', 1, 'section has no name']);
  });

  test('reads bars after a section name', () => {
    expect(issues('[A] | C |')).toEqual([]);
    expect(bars('[A] | C |')).toEqual([['C']]);
  });

  test('is empty for empty text', () => {
    expect(parseSheet('')).toEqual({ song: { title: '', artist: '', sections: [] }, issues: [] });
    expect(parseSheet('\n\n  \n').song.sections).toEqual([]);
  });

  test('section suffixes belong to the label', () => {
    const song = parseSheet('[Verse 1] (x2)\n| C | G |').song;
    expect(song.sections.map((s) => s.name)).toEqual(['Verse 1 (x2)']);
    expect(song.sections[0]!.rows[0]!.bars.length).toBe(2);
    expect(parseSheet('[Solo] x4\n| C |').song.sections[0]!.name).toBe('Solo x4');
    expect(parseSheet('[Coda] "fade"\n| C |').song.sections[0]!.name).toBe('Coda fade');
    const intro = parseSheet('[Intro] C G Cmaj8 F');
    expect(intro.song.sections[0]!.name).toBe('Intro');
    expect(intro.song.sections[0]!.rows[0]!.bars.length).toBe(4);
    expect(intro.issues.find((i) => i.token === 'Cmaj8')?.column).toBe('[Intro] C G '.length + 1);
  });
});

describe('rows and bars', () => {
  test('one row per line, blank lines as space', () => {
    expect(rows('| C |\n| G |\n\n\n| Am |\n[B]\n\n| F |').map((r) => `${r.line} ${r.blankLinesBefore > 0}`)).toEqual(['1 false', '2 false', '5 true', '8 false']);
    expect(rows('| C |\n| G |\n\n\n| Am |\n\n| D |\n[B]\n\n| F |').map((r) => r.blankLinesBefore)).toEqual([0, 0, 2, 1, 0]);
  });

  test('reads bars between bar lines', () => {
    expect(bars('| C | Am | F | G |')).toEqual([['C', 'Am', 'F', 'G']]);
    expect(bars('|C|Am|F|G|')).toEqual([['C', 'Am', 'F', 'G']]);
    expect(bars('C | Am | F')).toEqual([['C', 'Am', 'F']]);
  });

  test('each chord is a bar without bar lines', () => {
    expect(bars('C Am F G')).toEqual([['C', 'Am', 'F', 'G']]);
    expect(bars('C % N.C. G')).toEqual([['C', '%', 'N.C.', 'G']]);
  });

  test('splits a bar evenly', () => {
    const bar = allBars('| Cm7 F7 |')[0]!;
    expect(content(bar)).toBe('Cm7 F7');
    expect(barItems(bar).map((i) => i.beats)).toEqual([1, 1]);
  });

  test('a standalone slash adds a beat', () => {
    expect(bars('| C / / G |')).toEqual([['C:3 G:1']]);
    expect(bars('| C/E / Am / |')).toEqual([['C/E:2 Am:2']]);
  });

  test('reads simile, no chord and empty bars', () => {
    expect(bars('| C | % | N.C. | NC | n.c. | |')).toEqual([['C', '%', 'N.C.', 'N.C.', 'N.C.', '']]);
    expect(bars('| | |')).toEqual([['', '']]);
    expect(bars('| C N.C. |')).toEqual([['C N.C.']]);
  });

  test('skips lines with only bar lines', () => {
    expect(rows('|\n||\n| C |').length).toBe(1);
  });

  test('keeps source positions', () => {
    const found = allBars('| C  | Dm7 G7 |');
    expect(found[0]!.span).toEqual({ line: 1, column: 3, length: 1 });
    expect(barItems(found[1]!).map((i) => i.span.column)).toEqual([8, 12]);
  });

  test('reads chart aliases', () => {
    // Holst's symbol(ascii:) spells these from the chord table (Cmaj7, Cm7b5, Cdim, Cdim7); the printed names are:
    expect(bars('C^ C^7 Ch7 Co Co7 F#m7b5 C-7 C6/9/E')).toEqual([['Cmaj7', 'Cmaj7', 'Cm7b5', 'C°', 'C°7', 'F#m7b5', 'Cm7', 'C6/9/E']]);
    expect(issues('C^ C^7 Ch7 Co Co7 F#m7b5 C-7 C6/9/E')).toEqual([]);
  });
});

describe('bar lines', () => {
  test('reads all bar lines', () => {
    expect(lines('|: C | D || E |. F :| G |')).toEqual([
      ['repeatStart', 'single'],
      ['single', 'double'],
      ['single', 'final'],
      ['single', 'repeatEnd'],
      ['single', 'final'],
    ]);
  });

  test('merges bar lines with nothing between', () => {
    expect(lines('|: C :| |: D :|')).toEqual([
      ['repeatStart', 'repeatEnd'],
      ['repeatStart', 'repeatEnd'],
    ]);
    expect(lines('| C || |: D :|')).toEqual([
      ['single', 'double'],
      ['repeatStart', 'repeatEnd'],
    ]);
  });

  test('double bar line at row start', () => {
    expect(lines('|| C | D |')[0]).toEqual(['double', 'single']);
  });

  test('reads a repeat count', () => {
    expect(allBars('|: C | G :| x3').map((b) => b.repeatTimes)).toEqual([null, 3]);
    expect(allBars('|: C | G :|x4').map((b) => b.repeatTimes)).toEqual([null, 4]);
    expect(allBars('|: C | G :|').map((b) => b.repeatTimes)).toEqual([null, null]);
  });

  test('flags bad repeat counts', () => {
    expect(issues('|: C :| x1')).toEqual(['Line 1: repeat count "x1" should be x2 or more']);
    expect(issues('| C x3 |')).toEqual(['Line 1: "x3" is ignored: a repeat count goes right after ":|"']);
  });

  test('the last bar gets a final bar line', () => {
    expect(lines('| C | G |')).toEqual([
      ['single', 'single'],
      ['single', 'final'],
    ]);
    expect(lines('| C | G ||').at(-1)).toEqual(['single', 'final']);
    expect(lines('| C | G |.').at(-1)).toEqual(['single', 'final']);
    expect(lines('|: C | G :|').at(-1)).toEqual(['single', 'repeatEnd']);
    expect(lines('| C |\n[B]\nG A\n"fine"').at(-1)).toEqual(['single', 'final']);
  });

  test('flags bar lines on the wrong side', () => {
    expect(issues(':| C |')).toEqual(['Line 1: ":|" should come after a bar']);
    expect(issues('|. C |')).toEqual(['Line 1: "|." should come after a bar']);
    expect(issues('|: C :| |:')).toEqual(['Line 1: "|:" should come before a bar']);
  });

  test('flags a stray colon', () => {
    expect(issues('|: C :|: D |')).toEqual(['Line 1: stray ":" (repeat signs are "|:" and ":|")']);
  });
});

describe('repeats and endings', () => {
  test('flags an unclosed repeat', () => {
    const found = issueList('|: C | G |');
    expect(found.length).toBe(1);
    expect([found[0]!.severity, found[0]!.column, found[0]!.token, found[0]!.message]).toEqual(['error', 1, '|:', 'repeat "|:" is never closed with ":|"']);
    expect(issues('|: C | G |\n|: D | A :|')).toEqual(['Line 1: repeat "|:" is never closed with ":|"']);
  });

  test('closes a repeat on a later section', () => {
    expect(issues('[A]\n|: C | G |\n[B]\n| D | A :|')).toEqual([]);
  });

  test('warns when a repeat end has no start', () => {
    const found = issueList('| C | G :|');
    expect(found.length).toBe(1);
    expect([found[0]!.severity, found[0]!.column, found[0]!.token]).toEqual(['warning', 9, ':|']);
    expect(lines('| C | G :|').at(-1)).toEqual(['single', 'repeatEnd']);
  });

  test('accepts endings including a third', () => {
    expect(issues('|: C | 1. G :| 2. F :| 3. Am |')).toEqual([]);
    expect(endingNumbers('|: C | 1. G :| 2. F :| 3. Am |')).toEqual([null, 1, 2, 3]);
  });

  test('runs an ending to the next non-single bar line', () => {
    expect(allBars('|: C | 1. D | E | F :| 2. G | A || B |').map((b) => b.ending)).toEqual([
      null,
      ending([1], '1.', true, false),
      ending([1], '1.', false, false),
      ending([1], '1.', false, true),
      ending([2], '2.', true, false),
      ending([2], '2.', false, true),
      null,
    ]);
    expect(endingNumbers('|: C | 1. D :| 2. E | F\n| G |')).toEqual([null, 1, 2, 2, null]);
  });

  test('reads stuck endings and endings without bar lines', () => {
    expect(endingNumbers('|: C | 1.G :| 2.F |')).toEqual([null, 1, 2]);
    expect(bars('|: C | 1.G :| 2.F |')).toEqual([['C', 'G', 'F']]);
    expect(allBars('|: C | D :|\n2. E F').map((b) => b.ending?.isEnd ?? null)).toEqual([null, null, false, true]);
    expect(issues('|: C | D :|\n2. E F')).toEqual([]);
  });

  test('flags an ending outside a repeat', () => {
    const found = issueList('| C | 1. G | F |');
    expect(found.length).toBe(1);
    expect([found[0]!.column, found[0]!.token, found[0]!.message]).toEqual([7, '1.', 'ending "1." is not in a repeat (end it with ":|", or put it after one)']);
    expect(allBars('| C | 1. G | F |')[1]!.ending).toEqual(ending([1], '1.', true, false));
  });

  test('flags misplaced or doubled endings', () => {
    expect(issues('|: C 1. G :|')).toEqual(['Line 1: ending "1." should come before the first chord of the bar']);
    expect(bars('|: C 1. G :|')).toEqual([['C !1. G']]);
    expect(issues('|: C | 1. 2. G :|')).toEqual(['Line 1: bar has a second ending "2."']);
    expect(issues('|: C :| 0. G |')).toEqual(['Line 1: ending "0." should be numbered from 1']);
  });

  test('reads list and range endings', () => {
    const labels = (text: string) => allBars(text).map((b) => (b.ending ? `[${b.ending.numbers.join(', ')}] ${b.ending.label}` : null));
    expect(labels('|: C | 1.2. E :| 3. F |')).toEqual([null, '[1, 2] 1., 2.', '[3] 3.']);
    expect(issues('|: C | 1.2. E :| 3. F |')).toEqual([]);
    expect(labels('|: C | 1.-3. E :| 4. F |')).toEqual([null, '[1, 2, 3] 1.–3.', '[4] 4.']);
    expect(allBars('|: C | 1.2.E :|').map((b) => `${content(b)} ${b.ending?.label ?? 'nil'}`)).toEqual(['C nil', 'E 1., 2.']);
    expect(issues('|: C | 2.1. E :|')).toEqual(['Line 1: ending "2.1." should list its numbers in order']);
    expect(issues('|: C | 3.-1. E :|')).toEqual(['Line 1: ending "3.-1." should go from a lower number to a higher one']);
  });
});

describe('time signatures', () => {
  test('reads time signatures with no default', () => {
    const found = allBars('| 3/4 C | D | 6/8 E |');
    expect(found[0]!.timeSignature).toEqual({ text: '3/4', upper: 3, lower: 4 });
    expect(found[1]!.timeSignature).toBeNull();
    expect(found[2]!.timeSignature).toEqual({ text: '6/8', upper: 6, lower: 8 });
    expect(allBars('3/4 C D')[0]!.timeSignature?.text).toBe('3/4');
  });

  test('reads a time signature with an ending in either order', () => {
    const bar = allBars('|: C | 1. 3/4 G :| 3/4 2. F |')[1]!;
    expect(bar.ending?.numbers).toEqual([1]);
    expect(bar.timeSignature?.text).toBe('3/4');
    expect(issues('|: C | 1. 3/4 G :| 3/4 2. F |')).toEqual([]);
    expect(bars('| 4/4 | C |')).toEqual([['', 'C']]);
  });

  test('flags misplaced time signatures', () => {
    expect(issues('| C 3/4 |')).toEqual(['Line 1: time signature "3/4" should be at the start of the bar']);
    expect(bars('| C 3/4 |')).toEqual([['C !3/4']]);
    expect(issues('| 3/4 4/4 C |')).toEqual(['Line 1: bar has a second time signature "4/4"']);
    expect(issues('| 3/5 C |')).toEqual(['Line 1: unknown time signature "3/5"']);
    expect(issues('C D 3/4')).toEqual(['Line 1: time signature "3/4" has no chord after it']);
  });
});

describe('notes', () => {
  test('attaches notes to bars', () => {
    const found = allBars('| C "rit." | G |');
    expect(found[0]!.notes).toEqual(['rit.']);
    expect(found[1]!.notes).toEqual([]);
    expect(allBars('C "rit." G')[0]!.notes).toEqual(['rit.']);
    expect(allBars('"Intro" | C | G | "x2"').map((b) => b.notes)).toEqual([['Intro'], ['x2']]);
    expect(allBars('| C | "tacet" |').map((b) => `${content(b)}|${JSON.stringify(b.notes)}`)).toEqual(['C|[]', '|["tacet"]']);
  });

  test('note lines go under the previous row', () => {
    const found = rows('| C |\n"Slowly"\n"Twice"');
    expect(found.length).toBe(1);
    expect(found[0]!.notes.map((n) => n.text)).toEqual(['Slowly', 'Twice']);
    const song = parseSheet('| C |\n[B]\n"Drums only"\n| G |').song;
    expect(song.sections[1]!.rows.map((r) => `${r.bars.length} ${JSON.stringify(r.notes.map((n) => n.text))}`)).toEqual(['0 ["Drums only"]', '1 []']);
  });

  test('flags a stray quote and keeps the bars after it', () => {
    const found = issueList('| C | G "rit. |');
    expect(found.length).toBe(1);
    expect([found[0]!.column, found[0]!.token, found[0]!.message]).toEqual([9, '"rit.', 'note has no closing quote: "rit.']);
    expect(allBars('| C | G "rit. |').map((b) => b.notes)).toEqual([[], ['rit.']]);
    expect(bars('| C | "unclosed note | G |')).toEqual([['C', '', 'G']]);
    expect(allBars('| C | "unclosed note | G |').map((b) => b.notes)).toEqual([[], ['unclosed note'], []]);
    expect(allBars('|: C "rit. :| D |').map((b) => `${content(b)} ${b.end} ${JSON.stringify(b.notes)}`)).toEqual(['C repeatEnd ["rit."]', 'D final []']);
    expect(allBars('| C "to the end').map((b) => b.notes)).toEqual([['to the end']]);
  });
});

describe('errors', () => {
  test('flags unknown chords and keeps them', () => {
    expect(issues('| C |\n| Dm7 |\n\n| Cmaj8 | G |')).toEqual(['Line 4: unknown chord "Cmaj8"']);
    const found = issueList('| Cmaj8 |');
    expect([found[0]!.severity, found[0]!.line, found[0]!.column, found[0]!.token]).toEqual(['error', 1, 3, 'Cmaj8']);
    expect(bars('| Cmaj8 | G |')).toEqual([['!Cmaj8', 'G']]);
    expect(bars('C Hm F')).toEqual([['C', '!Hm', 'F']]);
  });

  test('flags slashes with no chord before', () => {
    const found = issueList('| / G | C |');
    expect(found.length).toBe(1);
    expect([found[0]!.column, found[0]!.token, found[0]!.message]).toEqual([3, '/', '"/" has no chord before it']);
    expect(issues('| N.C. | / / |')).toEqual([]);
    expect(issues('C / G')).toEqual(['Line 1: beat slashes need bar lines around them: "| C / G |"']);
    expect(bars('C / G')).toEqual([['C', '!/', 'G']]);
  });

  test('flags misused similes', () => {
    expect(issues('| C % |')).toEqual(['Line 1: "%" should be alone in its bar']);
    expect(issues('| % | C |')).toEqual(['Line 1: "%" has no bar before it to repeat']);
    expect(issues('| C | G | %% |')).toEqual(['Line 1: the two-bar repeat "%%" isn\'t supported yet; write % % (a % in each bar)']);
  });

  test('sorts issues', () => {
    expect(issueList('| Xx | Yy |\n| Cmaj8 |').map((i) => [i.line, i.column])).toEqual([
      [1, 3],
      [1, 8],
      [2, 3],
    ]);
  });
});

describe('chord symbols', () => {
  const names = (text: string) =>
    allBars(text).map((bar) => {
      const kind = barItems(bar)[0]?.kind;
      return kind?.type === 'chord' ? kind.name : '!';
    });

  test('accepts jazz chords with normalised names', () => {
    const text =
      'Cmi7 Cma7 C7b9b13 C13b9 C9#11 C13#11 Bb13#11 C7#9b13 C7b9#11 C7#9#5 C7#5#9 C7b9b5 Cmaj9#11 C7sus4b9 A7(#5,#9) C7+ C9+ Em(b5) Am7-5 Aadd2 Bbm9(11)/F';
    expect(names(text)).toEqual([
      'Cm7', 'Cmaj7', 'C7♭9♭13', 'C13♭9', 'C9♯11', 'C13♯11', 'B♭13♯11', 'C7♯9♭13', 'C7♭9♯11', 'C7♯9♯5', 'C7♯5♯9', 'C7♭9♭5', 'Cmaj9♯11',
      'C7sus4♭9', 'A7(♯5,♯9)', 'C7♯5', 'C9♯5', 'Em(♭5)', 'Am7♭5', 'Aadd2', 'B♭m9(11)/F',
    ]);
    expect(issues(text)).toEqual([]);
  });

  test('normalises qualities', () => {
    expect(names('C-9b5 Cmin11b13 CMaj9#11 CΔ13 C^9#11 Cdim9 Co11 Caug9 Ch9 Cø11 F#-7b5/E')).toEqual([
      'Cm9♭5', 'Cm11♭13', 'Cmaj9♯11', 'Cmaj13', 'Cmaj9♯11', 'C°9', 'C°11', 'C+9', 'Cø9', 'Cø11', 'F♯m7♭5/E',
    ]);
    expect(names('CmMaj9 C-Δ9 Cm(maj9)')).toEqual(['Cm(maj9)', 'Cm(maj9)', 'Cm(maj9)']);
    expect(names('C+7 Cmaj7#5 C-maj7')).toEqual(['C+7', 'C+maj7', 'Cm(maj7)']);
  });

  test('keeps spellings and reads notes', () => {
    expect(names('C#7b9b13 Db7b9b13')).toEqual(['C♯7♭9♭13', 'D♭7♭9♭13']);
    const items = allBars('| Cmi7 | Db7b9b13 |').map((b) => barItems(b)[0]!);
    const first = items[0]!.kind;
    const second = items[1]!.kind;
    expect(first.type === 'chord' && first.name === 'Cm7' && first.chord.quality === 'm7').toBe(true);
    expect(second.type === 'chord' && second.name === 'D♭7♭9♭13' && second.chord.pitchClasses.size === 6).toBe(true);
  });

  test.each(['Cmaj8', 'Hm7', 'C/X', 'C7b', 'Cm+', 'Cxyz', 'Bob'])('flags malformed symbol %s', (bad) => {
    expect(issues(`| ${bad} |`)).toEqual([`Line 1: unknown chord "${bad}"`]);
  });
});

describe('beat slashes', () => {
  test('reads attached slashes', () => {
    expect(bars('| C/// | C// G |')).toEqual([['C:4', 'C:3 G:1']]);
    expect(issues('| C/// | C// G |')).toEqual([]);
    expect(bars('C/// G///')).toEqual([['C:4', 'G:4']]);
    expect(bars('| C/E/ Am |')).toEqual([['C/E:2 Am:1']]);
    expect(bars('| C // G |')).toEqual([['C:3 G:1']]);
  });

  test('continues the previous chord', () => {
    expect(bars('| C | / / G / |')).toEqual([['C', '/:2 G:2']]);
    expect(issues('| C | / / G / |')).toEqual([]);
    const bar = allBars('| C | / / |')[1]!;
    expect(barItems(bar).length).toBe(1);
    expect(barItems(bar)[0]!.kind.type).toBe('continuation');
    expect(barItems(bar)[0]!.beats).toBe(2);
  });
});

describe('lyric lines', () => {
  test('shows mostly non-chord lines as notes', () => {
    const text = '| C | G |\nHey there, this is a lyric line';
    const found = issueList(text);
    expect(found.length).toBe(1);
    expect([found[0]!.severity, found[0]!.line, found[0]!.column, found[0]!.wholeLine]).toEqual(['warning', 2, 1, true]);
    expect(issues(text)).toEqual([`Line 2 ${LYRIC_LINE_MESSAGE}`]);
    expect(rows(text).length).toBe(1);
    expect(rows(text)[0]!.notes).toEqual([{ text: 'Hey there, this is a lyric line', fromTextLine: true }]);
  });

  test('leaves real chord lines alone', () => {
    expect(issues('A E F#m D')).toEqual([]);
    expect(bars('A E F#m D')).toEqual([['A', 'E', 'F#m', 'D']]);
    expect(issues('Am Am Am Am')).toEqual([]);
    expect(issues('Dm7 G7 Cmaj7 Xx')).toEqual(['Line 1: unknown chord "Xx"']);
    expect(issues('| hello there my | friend |').length).toBe(4);
    expect(issues('Hello there')).toEqual(['Line 1: unknown chord "Hello"', 'Line 1: unknown chord "there"']);
  });

  test('turns chords over lyrics into rows with notes', () => {
    const chart = `[Verse]
        A                E/G#
I heard that you're settled down
        F#m                  D
That you found a girl and you're married now`;
    const result = parseSheet(chart);
    expect(result.issues.map((i) => `${i.line} ${i.severity}`)).toEqual(['3 warning', '5 warning']);
    expect(result.song.sections[0]!.rows.map((r) => r.bars.map(content))).toEqual([
      ['A', 'E/G#'],
      ['F#m', 'D'],
    ]);
    expect(result.song.sections[0]!.rows.map((r) => r.notes.map((n) => n.text))).toEqual([["I heard that you're settled down"], ["That you found a girl and you're married now"]]);
    const intro = parseSheet('[Intro]\nDrums and bass only here\n| C |').song;
    expect(intro.sections[0]!.rows.map((r) => `${r.bars.length} ${JSON.stringify(r.notes.map((n) => n.fromTextLine))}`)).toEqual(['0 [true]', '1 []']);
  });
});

describe('words are not chords', () => {
  const sections = (text: string) => parseSheet(text).song.sections.map((s) => `${s.name ?? 'nil'} ${JSON.stringify(s.rows.map((r) => r.bars.map(content)))}`);
  const hint = (name: string) => `is read as the section "${name}"; write [${name}] for a section`;

  test.each(['CHORUS', 'Verse', 'Intro:', '(Chorus)', 'Bridge', 'Chorus,'])('rejects %s as a chord', (word) => {
    expect(issues(`| ${word} | C |`)).toEqual([`Line 1: unknown chord "${word}"`]);
  });

  test.each([
    ['CHORUS', 'CHORUS'],
    ['Verse', 'Verse'],
    ['Intro:', 'Intro'],
    ['(Chorus)', 'Chorus'],
    ['Verse 1:', 'Verse 1'],
    ['  Guitar Solo', 'Guitar Solo'],
    ['Pre-Chorus:', 'Pre-Chorus'],
  ])('reads %s as a section', (line, name) => {
    const text = `${line}\n| C | G |`;
    expect(sections(text)).toEqual([`${name} [["C","G"]]`]);
    const found = issueList(text);
    expect(found.length).toBe(1);
    expect([found[0]!.severity, found[0]!.line, found[0]!.token, found[0]!.message, found[0]!.wholeLine]).toEqual(['warning', 1, line.trim(), hint(name), true]);
  });

  test('reads chords after a section label', () => {
    const text = '| D |\nIntro: C G Am F\nIntro: | C | Cmaj8 |';
    expect(sections(text)).toEqual(['nil [["D"]]', 'Intro [["C","G","Am","F"]]', 'Intro [["C","!Cmaj8"]]']);
    expect(issueList(text).map((i) => `${i.line} ${i.column} ${i.token} ${i.severity}`)).toEqual(['2 1 Intro: warning', '3 1 Intro: warning', '3 14 Cmaj8 error']);
    expect(issues('Verse 1:\n| C |')).toEqual(['Line 1 is read as the section "Verse 1"; write [Verse 1] for a section']);
  });

  test('needs a section word', () => {
    expect(issues('Key: G')).toEqual([]);
    expect(issues('| C |\nKey: G')).toEqual(['Line 2: header line "Key:" should be at the top']);
    expect(issues('Key: sol')).toEqual(['Line 1: can\'t read the value of "Key:"']);
    expect(parseSheet('Key: G\nNotes: Live\n| C |').song.sections.flatMap((s) => s.rows).length).toBe(1);
    expect(issues('Tempo: fast')).toEqual(['Line 1: unknown chord "Tempo:"', 'Line 1: unknown chord "fast"']);
    expect(issues('Time: 6/8')).toEqual(['Line 1: unknown chord "Time:"', 'Line 1: time signature "6/8" has no chord after it']);
    expect(sections('(Am)')).toEqual(['nil [["!(Am)"]]']);
    for (const line of ['A E F#m D', 'Am Am Am Am', 'C2 Dsus', 'Verse C G']) {
      expect(parseSheet(line).song.sections.map((s) => s.name), line).toEqual([null]);
    }
    expect(issues('A E F#m D\nAm Am Am Am\nC2 Dsus')).toEqual([]);
    // Holst's table symbols are Csus2 and Dsus4; the printed names keep what was typed.
    expect(issues('C2 Dsus')).toEqual([]);
  });

  test('flags dashes once per line', () => {
    expect(issues('C - G - Am - F')).toEqual(['Line 1: "-" isn\'t a bar line; use | between bars (3 times)']);
    const found = issueList('C - G - Am - F');
    expect([found[0]!.column, found[0]!.token, found[0]!.count]).toEqual([3, '-', 3]);
  });

  test('ignores a stray repeat count', () => {
    expect(bars('C G Am F x2')).toEqual([['C', 'G', 'Am', 'F']]);
    const first = issueList('C G Am F x2')[0];
    expect(first?.severity === 'warning' && first.column === 10).toBe(true);
    expect(bars('| C | G | Am | F | x2')).toEqual([['C', 'G', 'Am', 'F']]);
    expect(issues('| C | G | Am | F | x2')).toEqual(['Line 1: "x2" is ignored: a repeat count goes right after ":|"']);
    expect(bars('| C | x2 | G |')).toEqual([['C', 'G']]);
    expect(allBars('|: C :| x2')[0]!.repeatTimes).toBe(2);
  });

  test.each(['¦', '│', '｜'])('reads the lookalike bar line %s', (ch) => {
    const text = `${ch} C ${ch} G ${ch} Am ${ch} F ${ch}`;
    expect(bars(text)).toEqual([['C', 'G', 'Am', 'F']]);
    const found = issueList(text);
    expect(found.length).toBe(1);
    expect([found[0]!.severity, found[0]!.column, found[0]!.token, found[0]!.count, found[0]!.message]).toEqual(['warning', 1, ch, 1, `"${ch}" is read as the bar line "|"`]);
  });

  test('lookalikes in quotes and repeat signs', () => {
    const bar = allBars('¦: C :¦')[0]!;
    expect([bar.start, bar.end]).toEqual(['repeatStart', 'repeatEnd']);
    expect(allBars('| C "a¦b" |')[0]!.notes).toEqual(['a¦b']);
  });

  test('flags an unclosed parenthesis', () => {
    expect(issues('| Bb7(b9 | C |')).toEqual(['Line 1: chord "Bb7(b9" has no closing ")"']);
    expect(issues('| C7(b9, |')).toEqual(['Line 1: chord "C7(b9," has no closing ")"']);
    expect(bars('| Bb7(b9) |')).toEqual([['Bb7b9']]);
  });

  test('merges identical messages on one line', () => {
    expect(issues('/ C / G /')).toEqual(['Line 1: beat slashes need bar lines around them: "| C / G |" (3 times)']);
    expect(issues('| Xx | Xx |\n| Xx |')).toEqual(['Line 1: unknown chord "Xx" (2 times)', 'Line 2: unknown chord "Xx"']);
    expect(issues('| Xx | Yy |')).toEqual(['Line 1: unknown chord "Xx"', 'Line 1: unknown chord "Yy"']);
  });

  test("reads the tester's section styles", () => {
    const text = 'Verse 1:\n| C | G | Am | F |\n(Chorus)\n| F | C | G | G |\nIntro: C G Am F\nCHORUS\n| F | C |';
    expect(parseSheet(text).song.sections.map((s) => s.name)).toEqual(['Verse 1', 'Chorus', 'Intro', 'CHORUS']);
    expect(issueList(text).every((i) => i.severity === 'warning')).toBe(true);
  });
});
