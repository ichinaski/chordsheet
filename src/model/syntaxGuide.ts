// The Sheet syntax guide. Each rule has a concise description (`backticks` mark syntax), optional shortcut
// rows, and an example rendered by the same engine as the preview. From Holst's SheetSyntaxGuide.swift.

export interface SyntaxItem {
  syntax: string;
  meaning: string;
}

export interface SyntaxRule {
  id: string;
  title: string;
  text: string;
  items?: SyntaxItem[];
  example?: string;
  keywords: string[];
}

export const SYNTAX_INTRODUCTION = 'Type chords as plain text to build a printable chord sheet. Everything the editor understands is below.';

export const SYNTAX_RULES: SyntaxRule[] = [
  {
    id: 'bars',
    title: 'Rows and bars',
    text: 'Each line is a row; put `|` between bars. Up to 4 bars take a quarter width each; 5–8 split the row evenly; longer rows wrap.',
    example: '| C | Am | F | G |\n| Dm7 | G7 | C | C | F | G | C | C |',
    keywords: ['bar', 'line', 'row', 'wrap', 'width', '|'],
  },
  {
    id: 'quick-rows',
    title: 'Rows without bar lines',
    text: 'On a line with no bar lines, each chord becomes one bar.',
    example: 'C Am F G',
    keywords: ['quick', 'plain', 'no bar lines'],
  },
  {
    id: 'header',
    title: 'Title, artist, notes and key',
    text: 'Title, Artist, Notes (tempo, feel, capo) and Key live above the editor. Finished header lines at the top of the text move into them: `Title:`, `Artist:`, `Notes:`, `Key: Bbm`. Key drives Roman numerals and is never printed.',
    example: 'Title: Blue Bossa\nArtist: Kenny Dorham\nNotes: Medium bossa · 140 BPM\nKey: Cm\n\n| Cm7 | Fm7 | Dm7b5 | G7 |',
    keywords: ['header', 'title', 'artist', 'notes', 'key', 'tempo', 'capo', 'feel'],
  },
  {
    id: 'sections',
    title: 'Sections',
    text: '`[Name]` starts a section. Add a suffix like `[Chorus] (x2)` or `[Chorus] "softly"` to include it in the label, or follow with chords on the same line (`[Intro] C G Am F`). Blank lines add vertical space. Plain headings like `Verse 1:` or `CHORUS` also work, with a note.',
    example: '[Intro] C G Am F\n\n[Verse]\n| C | Am | F | G |\n[Chorus] (x2)\n| F | G | C | C |',
    keywords: ['section', 'verse', 'chorus', 'intro', 'blank', 'space', 'heading'],
  },
  {
    id: 'bar-lines',
    title: 'Double and final bar lines',
    text: '`||` is a double bar line (also allowed at the start of a row) and `|.` is a final bar line. The last bar always gets a final bar line unless it ends a repeat.',
    example: '|| C | F || G | C |.',
    keywords: ['double', 'final', 'end', '||', '|.'],
  },
  {
    id: 'repeats',
    title: 'Repeats',
    text: '`|:` and `:|` mark a repeat. Add a count right after `:|` for more than two passes: `:| x3`.',
    example: '|: C | F | G | C :| x3',
    keywords: ['repeat', 'loop', 'times', '|:', ':|', 'x3'],
  },
  {
    id: 'endings',
    title: 'Endings',
    text: 'Put `1.`, `2.`, `1.2.` or `1.-3.` before the first chord of an ending (with or without a space: `1.Gm`). The bracket runs to the next repeat sign or double bar line.',
    example: '|: C | F | 1. G | G7 :|\n| 2. G | C |.\n|: Am | 1.2. E7 :| 3.Am |.',
    keywords: ['ending', 'volta', 'bracket', 'first', 'second', '1.', '2.'],
  },
  {
    id: 'beats',
    title: 'Several chords in a bar',
    text: 'Chords in one bar share it evenly. A `/` adds a beat to the chord before it: `C / / G` is 3 beats of C and 1 of G, `C///` is `C / / /`, and `//` is `/ /`. Leading slashes continue the previous bar’s chord. `C/E` is a slash chord.',
    example: '| Cm7 F7 | C / / G | C/// | // G7 / |\n| C/E F |',
    keywords: ['beat', 'slash', 'split', 'continuation', 'multiple', '/'],
  },
  {
    id: 'contents',
    title: 'Repeat a bar, no chord, empty bar',
    text: '`%` repeats the previous bar, `N.C.` (or `NC`) means no chord, and `| |` is an empty bar.',
    example: '| C | % | N.C. | | G7 |',
    keywords: ['simile', 'percent', 'no chord', 'tacet', 'rest', 'empty', '%', 'nc'],
  },
  {
    id: 'time',
    title: 'Time signatures',
    text: 'Put a time signature like `3/4` or `6/8` at the start of a bar. Nothing is shown by default.',
    example: '| 4/4 C | F | 3/4 G | C |',
    keywords: ['meter', 'time signature', '3/4', '4/4', '6/8'],
  },
  {
    id: 'notes',
    title: 'Notes and lyrics',
    text: 'Text in double quotes prints as a note: on its own line under the previous row, or inside a bar attached to that bar. Unquoted lyric lines also print as notes (flagged in amber unless quoted).',
    example: '| C | F "rit." | G | C |\n"Last time: hold the C"\nC G Am F\nLet it be, let it be',
    keywords: ['note', 'lyric', 'lyrics', 'text', 'quote', 'annotation', 'comment'],
  },
  {
    id: 'chords',
    title: 'Chord symbols',
    text: 'Root, quality, extension, alterations (`b9`, `#11`, `-5`, `add9`, `alt`, or `7(#5,#9)`) and optional bass (`/E`). Your sharp/flat spelling is kept (`Bb` → B♭, `A#` → A♯).',
    items: [
      { syntax: '^, ^9, Δ', meaning: 'Major 7th (C^ → Cmaj7)' },
      { syntax: 'm, mi, -', meaning: 'Minor (C-7 → Cm7)' },
      { syntax: 'h, h7, ø', meaning: 'Half-diminished (Bh7 → Bm7♭5)' },
      { syntax: 'o, o7, dim', meaning: 'Diminished (Ao7 → A°7)' },
      { syntax: '+, aug', meaning: 'Augmented (G+ → G+)' },
      { syntax: 'sus, sus2, sus4', meaning: 'Suspended' },
      { syntax: '6/9, add9, alt', meaning: 'Extensions and altered' },
      { syntax: '/E', meaning: 'Slash bass note (C/E)' },
    ],
    example: '| C^ | Bh7 E7b9 | Ao7 | Dm9 G13#11 |\n| C-7 | F7(#5,#9) | Bbmaj9#11 | Am7-5 |',
    keywords: ['chord', 'symbol', 'major', 'minor', 'diminished', 'half-diminished', 'augmented', 'slash', 'bass', 'accidental', 'sharp', 'flat'],
  },
  {
    id: 'mistakes',
    title: 'Errors and notes',
    text: 'Unreadable tokens are errors: listed under the editor, marked red on screen, and printed as typed (Print and Export ask first). Ambiguous lines (unquoted lyrics, `Verse 1:`) show as amber notes. Click any issue to jump to it.',
    example: '| C | Cmaj8 | G |',
    keywords: ['error', 'warning', 'issue', 'mistake', 'red', 'amber'],
  },
  {
    id: 'fitting',
    title: 'Pages and layout',
    text: 'Crowded bars tighten spacing and shrink their own chords to stay on one line. A sheet just over one page shrinks to fit (Fit to 1 Page, default 85%); longer sheets paginate and repeat split section names (“Verse (cont.)”). Paper, margins, sizes, spelling, Roman numerals and transpose live in the Settings panel; Save as Defaults keeps them for every sheet in this browser.',
    keywords: ['page', 'fit', 'layout', 'paper', 'roman', 'numeral', 'transpose', 'pdf', 'print', 'settings'],
  },
];

/** Rules matching every word of `query` (case-insensitive) across title, text, shortcuts, example and keywords. */
export function searchSyntax(query: string): SyntaxRule[] {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter((t) => t !== '');
  if (terms.length === 0) return SYNTAX_RULES;
  return SYNTAX_RULES.filter((rule) => {
    const haystack = [rule.title, rule.text, rule.example ?? '', ...rule.keywords, ...(rule.items ?? []).flatMap((i) => [i.syntax, i.meaning])]
      .join('\n')
      .toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}
