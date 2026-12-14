// Notes, keys, the chord table and the one chord grammar the sheet reads symbols with. A port of Holst's
// HolstModel (PitchClass, MusicalKey, KeyFinder, ChordTable, ChordSymbolGrammar, Chord), kept
// result-for-result compatible. Plain TypeScript, no DOM.

export type Spelling = 'sharps' | 'flats';

export const FLAT = '♭';
export const SHARP = '♯';

export function pc(value: number): number {
  return ((value % 12) + 12) % 12;
}

/** Semitones going up from `a` to `b`, in 0..<12. */
export function semitonesUp(a: number, b: number): number {
  return (b - a + 12) % 12;
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** The most common spelling of each pitch class in chord charts when no key says otherwise. */
const COMMON_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export function withGlyphs(text: string): string {
  if (text.length <= 1) return text;
  return text[0] + text.slice(1).replace(/#/g, SHARP).replace(/b/g, FLAT);
}

/** Note name of a pitch class. `ascii` uses # and b; otherwise real sharp and flat glyphs. */
export function pitchName(pitch: number, spelling: Spelling | null = null, ascii = false): string {
  const table = spelling === 'sharps' ? SHARP_NAMES : spelling === 'flats' ? FLAT_NAMES : COMMON_NAMES;
  const name = table[pc(pitch)]!;
  return ascii ? name : withGlyphs(name);
}

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function naturalValue(letter: string): number | null {
  const v = NATURAL[letter.toUpperCase()];
  return v === undefined ? null : v;
}

/** Parses "C", "f#", "Bb", "E♭". */
export function parsePitch(text: string): { pitch: number; spelling: Spelling | null } | null {
  const normalized = text.replace(/♯/g, '#').replace(/♭/g, 'b');
  const first = normalized[0];
  if (!first) return null;
  const natural = naturalValue(first);
  if (natural === null) return null;
  const rest = normalized.slice(1);
  if (rest === '') return { pitch: pc(natural), spelling: null };
  if (rest === '#') return { pitch: pc(natural + 1), spelling: 'sharps' };
  if (rest === 'b') return { pitch: pc(natural - 1), spelling: 'flats' };
  return null;
}

// MARK: - Keys

export type Mode = 'major' | 'minor';

export interface MusicalKey {
  tonic: number;
  mode: Mode;
}

export const ALL_KEYS: MusicalKey[] = Array.from({ length: 12 }, (_, i) => [
  { tonic: i, mode: 'major' as Mode },
  { tonic: i, mode: 'minor' as Mode },
]).flat();

export function keysEqual(a: MusicalKey | null | undefined, b: MusicalKey | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.tonic === b.tonic && a.mode === b.mode;
}

export function keySpelling(key: MusicalKey): Spelling {
  const flatMajor = [5, 10, 3, 8, 1, 6];
  const flatMinor = [2, 7, 0, 5, 10, 3];
  return (key.mode === 'major' ? flatMajor : flatMinor).includes(key.tonic) ? 'flats' : 'sharps';
}

/** "C major", "F♯ minor". */
export function keyName(key: MusicalKey): string {
  return pitchName(key.tonic, keySpelling(key)) + (key.mode === 'major' ? ' major' : ' minor');
}

/** "C", "F♯m". */
export function keyShortName(key: MusicalKey, ascii = false): string {
  return pitchName(key.tonic, keySpelling(key), ascii) + (key.mode === 'major' ? '' : 'm');
}

export function transposeKey(key: MusicalKey, semitones: number): MusicalKey {
  return { tonic: pc(key.tonic + semitones), mode: key.mode };
}

function keyScale(key: MusicalKey): Set<number> {
  const steps = key.mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  return new Set(steps.map((s) => pc(key.tonic + s)));
}

/** Letter step above the tonic for each semitone above it. */
const LETTER_STEPS = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

/** Note name of a pitch class in a key (letters follow the scale; a typed spelling is kept outside it). */
export function keyNoteName(key: MusicalKey, pitch: number, typed: Spelling | null = null, ascii = false): string {
  const spelling = keySpelling(key);
  if (typed && !keyScale(key).has(pitch)) return pitchName(pitch, typed, ascii);
  const tonicLetter = pitchName(key.tonic, spelling, true)[0]!;
  const tonicIndex = LETTERS.indexOf(tonicLetter);
  const letter = LETTERS[(tonicIndex + LETTER_STEPS[semitonesUp(key.tonic, pitch)]!) % 7]!;
  const natural = naturalValue(letter)!;
  const offset = ((pitch - natural + 18) % 12) - 6;
  if (Math.abs(offset) > 1) return pitchName(pitch, spelling, ascii);
  const name = letter + (offset === 1 ? '#' : offset === -1 ? 'b' : '');
  return ascii ? name : withGlyphs(name);
}

export function romanNameOf(key: MusicalKey, pitch: number): string {
  const names =
    key.mode === 'major'
      ? ['I', `${FLAT}II`, 'II', `${FLAT}III`, 'III', 'IV', `${SHARP}IV`, 'V', `${FLAT}VI`, 'VI', `${FLAT}VII`, 'VII']
      : ['I', `${FLAT}II`, 'II', 'III', `${SHARP}III`, 'IV', `${SHARP}IV`, 'V', 'VI', `${SHARP}VI`, 'VII', `${SHARP}VII`];
  return names[semitonesUp(key.tonic, pitch)]!;
}

/** Roman numeral of a note as typed: the degree comes from the letter distance to the tonic. */
export function romanName(key: MusicalKey, pitch: number, natural: number): string {
  const letters = [0, 2, 4, 5, 7, 9, 11];
  const steps = key.mode === 'major' ? letters : [0, 2, 3, 5, 7, 8, 10];
  const tonicLetter = pitchName(key.tonic, keySpelling(key), true)[0]!;
  const tonicIndex = LETTERS.indexOf(tonicLetter);
  const letterIndex = letters.indexOf(pc(natural));
  if (tonicIndex < 0 || letterIndex < 0) return romanNameOf(key, pitch);
  const degree = (letterIndex - tonicIndex + 7) % 7;
  const step = steps[degree]!;
  const offset = ((semitonesUp(key.tonic, pitch) - step + 18) % 12) - 6;
  if (Math.abs(offset) > 1) return romanNameOf(key, pitch);
  const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  return (offset === 1 ? SHARP : offset === -1 ? FLAT : '') + numerals[degree]!;
}

// MARK: - Spelled notes and the chord table

export interface SpelledNote {
  letter: string;
  accidental: number;
}

export function spelledPitch(note: SpelledNote): number {
  return pc(NATURAL[note.letter]! + note.accidental);
}

export function formatNote(note: SpelledNote, ascii = false): string {
  if (note.accidental === 0) return note.letter;
  const sign = note.accidental > 0 ? (ascii ? '#' : SHARP) : ascii ? 'b' : FLAT;
  return note.letter + sign.repeat(Math.abs(note.accidental));
}

/** Parses "C", "Bb", "F#", "B♭", "F♯♯", "Fx", "G♮" (letters in any case). */
export function parseSpelledNote(raw: string): SpelledNote | null {
  const text = raw.trim();
  const chars = Array.from(text);
  const first = chars[0];
  if (!first || !'ABCDEFGabcdefg'.includes(first)) return null;
  const rest = chars.slice(1).join('');
  let accidental: number;
  switch (rest) {
    case '':
    case '♮':
      accidental = 0;
      break;
    case '#':
    case SHARP:
      accidental = 1;
      break;
    case '##':
    case SHARP + SHARP:
    case 'x':
    case '\u{1D12A}':
      accidental = 2;
      break;
    case 'b':
    case FLAT:
      accidental = -1;
      break;
    case 'bb':
    case FLAT + FLAT:
    case '\u{1D12B}':
      accidental = -2;
      break;
    default:
      return null;
  }
  return { letter: first.toUpperCase(), accidental };
}

export interface ChordType {
  id: string;
  symbol: string;
  display: string;
  aliases: string[];
}

/** Flats and sharps before a number become ♭ and ♯. */
function displaySymbol(symbol: string): string {
  let out = '';
  for (let i = 0; i < symbol.length; i++) {
    const c = symbol[i]!;
    const next = symbol[i + 1];
    if (c === 'b' && next !== undefined && /[0-9]/.test(next)) out += FLAT;
    else if (c === '#') out += SHARP;
    else out += c;
  }
  return out;
}

function type(id: string, symbol: string, opts: { display?: string; aliases?: string[] } = {}): ChordType {
  return { id, symbol, display: opts.display ?? displaySymbol(symbol), aliases: opts.aliases ?? [] };
}

export const CHORD_TYPES: ChordType[] = [
  type('maj', '', { aliases: ['maj', 'M'] }),
  type('m', 'm', { aliases: ['min', '-'] }),
  type('dim', 'dim', { display: '°', aliases: ['°', 'o'] }),
  type('aug', 'aug', { aliases: ['+'] }),
  type('sus2', 'sus2', { aliases: ['2'] }),
  type('sus4', 'sus4', { aliases: ['sus'] }),
  type('5', '5'),
  type('6', '6', { aliases: ['maj6'] }),
  type('m6', 'm6'),
  type('7', '7'),
  type('maj7', 'maj7', { aliases: ['Δ7'] }),
  type('m7', 'm7'),
  type('m7b5', 'm7b5', { aliases: ['ø', 'ø7', 'h', 'h7'] }),
  type('dim7', 'dim7', { display: '°7', aliases: ['°7', 'o7'] }),
  type('9', '9'),
  type('maj9', 'maj9', { aliases: ['Δ9'] }),
  type('m9', 'm9'),
  type('add9', 'add9'),
  type('madd9', 'madd9'),
  type('7sus4', '7sus4', { aliases: ['7sus'] }),
  type('6/9', '6/9', { aliases: ['69'] }),
  type('m6/9', 'm6/9', { aliases: ['m69'] }),
  type('mMaj7', 'm(maj7)', { aliases: ['mMaj7'] }),
  type('aug7', '+7', { aliases: ['aug7'] }),
  type('augMaj7', '+maj7', { aliases: ['augMaj7', 'maj7#5'] }),
  type('11', '11'),
  type('m11', 'm11'),
  type('maj7#11', 'maj7#11'),
  type('13', '13'),
  type('m13', 'm13'),
  type('maj13', 'maj13'),
  type('7b5', '7b5'),
  type('7#5', '7#5'),
  type('7b9', '7b9'),
  type('7#9', '7#9'),
  type('7#11', '7#11'),
  type('7b13', '7b13'),
  type('7alt', '7alt', { aliases: ['alt'] }),
  type('9sus4', '9sus4', { aliases: ['9sus'] }),
  type('add11', 'add11'),
  type('13sus4', '13sus4', { aliases: ['13sus'] }),
];

/** Normalises a quality so marker variants compare equal. A bare Δ (or ^) means maj7. */
function normalizeQuality(text: string): string {
  let q = text.replace(/♭/g, 'b').replace(/♯/g, '#').replace(/[\s()]/g, '');
  if (q === 'Δ' || q === '△' || q === '^') return 'maj7';
  q = q.replace(/Maj|MAJ|M|Δ|△|\^/g, 'maj');
  if (q.startsWith('min')) q = 'm' + q.slice(3);
  else if (q.startsWith('-')) q = 'm' + q.slice(1);
  return q;
}

const TYPES_BY_SPELLING: Map<string, ChordType> = (() => {
  const map = new Map<string, ChordType>();
  for (const t of CHORD_TYPES) {
    for (const spelling of [t.symbol, t.display, ...t.aliases]) map.set(normalizeQuality(spelling), t);
  }
  return map;
})();

export interface SpelledChord {
  root: SpelledNote;
  type: ChordType;
  bass: SpelledNote | null;
}

function spelledChordName(chord: SpelledChord, ascii = false): string {
  const base = formatNote(chord.root, ascii) + (ascii ? chord.type.symbol : chord.type.display);
  return chord.bass ? `${base}/${formatNote(chord.bass, ascii)}` : base;
}

function makeSpelledChord(root: SpelledNote, t: ChordType, bass: SpelledNote | null = null): SpelledChord {
  return { root, type: t, bass: bass && spelledPitch(bass) === spelledPitch(root) ? null : bass };
}

/** Parses a chord symbol with the table: root, quality, and a bass after the last `/`. */
export function parseTableChord(raw: string): SpelledChord | null {
  const input = raw.trim();
  const m = /^([A-Ga-g])(#|♯|b|♭)?/u.exec(input);
  if (!m) return null;
  const root = parseSpelledNote(m[0]);
  if (!root) return null;
  const rest = input.slice(m[0].length);
  const direct = TYPES_BY_SPELLING.get(normalizeQuality(rest));
  if (direct) return makeSpelledChord(root, direct);
  const slash = rest.lastIndexOf('/');
  if (slash < 0) return null;
  const slashType = TYPES_BY_SPELLING.get(normalizeQuality(rest.slice(0, slash)));
  if (!slashType) return null;
  const bassText = rest.slice(slash + 1);
  const bass = bassText ? parseSpelledNote(bassText) : null;
  if (!bass) return null;
  return makeSpelledChord(root, slashType, bass);
}

// MARK: - The grammar

type Marker = 'major' | 'minor' | 'diminished' | 'augmented' | 'halfDiminished';

const MARKER_ASCII: Record<Marker, string> = { major: 'maj', minor: 'm', diminished: 'dim', augmented: 'aug', halfDiminished: 'ø' };
const MARKER_DISPLAY: Record<Marker, string> = { major: 'maj', minor: 'm', diminished: '°', augmented: '+', halfDiminished: 'ø' };

type StructurePiece =
  | { kind: 'alter'; accidental: number; degree: number }
  | { kind: 'add'; degree: number }
  | { kind: 'sus'; degree: number }
  | { kind: 'alt' }
  | { kind: 'extend'; degree: number }
  | { kind: 'major'; degree: number };

export interface ChordStructure {
  marker: Marker | null;
  number: string | null;
  majorSeventh: boolean;
  pieces: StructurePiece[];
}

function upperTone(degree: number): number {
  if (degree === 2 || degree === 9) return 14;
  if (degree === 4 || degree === 11) return 17;
  return 21;
}

/** Semitones above the root, 0 to 23. */
export function structureTones(s: ChordStructure): number[] {
  let third: number | null = 4;
  let fifth: number | null = 7;
  let sixth: number | null = null;
  let seventh: number | null = null;
  const lower = new Set<number>();
  const upper = new Set<number>();
  switch (s.marker) {
    case 'minor':
      third = 3;
      break;
    case 'diminished':
      third = 3;
      fifth = 6;
      break;
    case 'augmented':
      fifth = 8;
      break;
    case 'halfDiminished':
      third = 3;
      fifth = 6;
      seventh = 10;
      break;
    default:
      break;
  }
  const degree = s.number !== null && /^\d+$/.test(s.number) ? Number(s.number) : s.number === '6/9' ? 6 : 0;
  const majorSeven = s.majorSeventh || (s.marker === 'major' && degree >= 7);
  const seventhTone = majorSeven ? 11 : s.marker === 'diminished' ? 9 : 10;
  switch (s.number) {
    case '5':
      third = null;
      break;
    case '6':
      sixth = 9;
      break;
    case '6/9':
      sixth = 9;
      upper.add(14);
      break;
    case '7':
      seventh = seventhTone;
      break;
    case '9':
      seventh = seventhTone;
      upper.add(14);
      break;
    case '11':
      seventh = seventhTone;
      upper.add(14);
      upper.add(17);
      if (s.marker === null) third = null;
      break;
    case '13':
      seventh = seventhTone;
      upper.add(14);
      upper.add(21);
      break;
    default:
      break;
  }
  for (const piece of s.pieces) {
    switch (piece.kind) {
      case 'alter':
        if (piece.degree === 5) fifth = 7 + piece.accidental;
        else if (piece.degree === 6) sixth = 9 + piece.accidental;
        else {
          const natural = upperTone(piece.degree);
          upper.delete(natural);
          upper.add(natural + piece.accidental);
        }
        break;
      case 'add':
      case 'extend':
        upper.add(upperTone(piece.degree));
        break;
      case 'sus':
        third = null;
        lower.add(piece.degree === 2 ? 2 : 5);
        break;
      case 'alt':
        seventh = seventh ?? 10;
        fifth = 8;
        upper.add(13);
        upper.add(15);
        break;
      case 'major':
        seventh = 11;
        if (piece.degree >= 9) upper.add(14);
        if (piece.degree === 11) upper.add(17);
        if (piece.degree === 13) upper.add(21);
        break;
    }
  }
  const all = new Set<number>([0]);
  for (const t of [third, fifth, sixth, seventh]) if (t !== null) all.add(t);
  for (const t of lower) all.add(t);
  for (const t of upper) all.add(t);
  return [...all].sort((a, b) => a - b);
}

export type ChordFamily = 'major' | 'minor' | 'dominant' | 'diminished' | 'augmented' | 'suspended' | 'power' | 'none';

function structureFamily(s: ChordStructure): ChordFamily {
  if (s.marker === 'diminished' || s.marker === 'halfDiminished') return 'diminished';
  if (s.marker === 'minor') return 'minor';
  const hasSus = s.pieces.some((p) => p.kind === 'sus');
  const hasSeventh = (s.number !== null && /^\d+$/.test(s.number) ? Number(s.number) : 0) >= 7 || s.pieces.some((p) => p.kind === 'alt');
  if (hasSeventh && structureTones(s).includes(10)) return 'dominant';
  if (hasSus) return 'suspended';
  if (s.marker === 'augmented') return 'augmented';
  if (s.number === '5') return 'power';
  return 'major';
}

interface GrammarPiece {
  ascii: string;
  display: string;
  meaning: StructurePiece[];
}

function sheetAccidentals(text: string): string {
  return text.replace(/b/g, FLAT).replace(/#/g, SHARP);
}

const QUALITY_MARKERS: [string, Marker][] = [
  ['maj', 'major'], ['min', 'minor'], ['dim', 'diminished'], ['aug', 'augmented'],
  ['ma', 'major'], ['mi', 'minor'], ['M', 'major'], ['Δ', 'major'], ['△', 'major'], ['^', 'major'],
  ['m', 'minor'], ['-', 'minor'], ['°', 'diminished'], ['o', 'diminished'], ['+', 'augmented'],
  ['ø', 'halfDiminished'], ['h', 'halfDiminished'],
];
const MAJOR_MARKERS = ['maj', 'ma', 'M', 'Δ', '△', '^'];
const NUMBERS = ['6/9', '69', '13', '11', '9', '7', '6', '5'];
const SUS = ['sus4', 'sus2', 'sus'];
const ADDITIONS = ['add13', 'add11', 'add9', 'add4', 'add2'];
const ALTERED_DEGREES = ['13', '11', '9', '6', '5'];
const PAREN_NUMBERS = ['13', '11', '9'];

const isLetter = (c: string) => /\p{L}/u.test(c);
const isDigit = (c: string | undefined) => c !== undefined && /\p{N}/u.test(c);

class SymbolReader {
  constructor(
    readonly chars: string[],
    public position: number,
  ) {}

  peek(offset = 0): string | undefined {
    return this.chars[this.position + offset];
  }

  next(option: string): boolean {
    const start = this.position;
    const found = this.take(option);
    this.position = start;
    return found;
  }

  /** Words (3+ letters) are read in any case; the one- and two-letter markers are not. */
  take(option: string): boolean {
    const o = Array.from(option);
    if (this.position + o.length > this.chars.length) return false;
    const next = this.chars.slice(this.position, this.position + o.length);
    const isWord = o.length >= 3 && o.slice(0, 3).every(isLetter);
    const same = isWord
      ? next.map((c) => c.toLowerCase()).join('') === o.map((c) => c.toLowerCase()).join('')
      : next.join('') === o.join('');
    if (!same) return false;
    this.position += o.length;
    return true;
  }

  takeAny(options: string[]): string | null {
    for (const o of options) if (this.take(o)) return o;
    return null;
  }

  readAlteration(): GrammarPiece | null {
    const start = this.position;
    const accidental = this.takeAny(['b', FLAT, '#', SHARP, '-', '+']);
    if (accidental !== null) {
      const degree = this.takeAny(ALTERED_DEGREES);
      if (degree !== null) {
        const flat = accidental === '-' || accidental === FLAT || accidental === 'b';
        const ascii = flat ? 'b' : '#';
        return { ascii: ascii + degree, display: sheetAccidentals(ascii) + degree, meaning: [{ kind: 'alter', accidental: flat ? -1 : 1, degree: Number(degree) }] };
      }
      this.position = start;
      return null;
    }
    const word = this.takeAny(ADDITIONS);
    if (word !== null) return { ascii: word, display: word, meaning: [{ kind: 'add', degree: Number(word.slice(3)) }] };
    if (this.take('alt')) return { ascii: 'alt', display: 'alt', meaning: [{ kind: 'alt' }] };
    const sus = this.takeAny(SUS);
    if (sus !== null) return { ascii: sus, display: sus, meaning: [{ kind: 'sus', degree: sus.endsWith('2') ? 2 : 4 }] };
    return null;
  }

  readParentheses(): GrammarPiece | null {
    const start = this.position;
    if (!this.take('(')) return null;
    const inner: GrammarPiece[] = [];
    for (;;) {
      let piece: GrammarPiece | null;
      if (this.takeAny(MAJOR_MARKERS) !== null) {
        const n = this.takeAny(['13', '11', '9', '7']);
        piece = n === null ? null : { ascii: `maj${n}`, display: `maj${n}`, meaning: [{ kind: 'major', degree: Number(n) }] };
      } else {
        piece = this.readAlteration();
        if (!piece) {
          const n = this.takeAny(PAREN_NUMBERS);
          piece = n === null ? null : { ascii: n, display: n, meaning: [{ kind: 'extend', degree: Number(n) }] };
        }
      }
      if (!piece) break;
      inner.push(piece);
      if (this.take(',')) continue;
      if (this.peek() === ')') break;
    }
    if (inner.length === 0 || !this.take(')')) {
      this.position = start;
      return null;
    }
    return {
      ascii: '(' + inner.map((p) => p.ascii).join(',') + ')',
      display: '(' + inner.map((p) => p.display).join(',') + ')',
      meaning: inner.flatMap((p) => p.meaning),
    };
  }
}

interface ParsedSuffix {
  structure: ChordStructure;
  ascii: string;
  display: string;
  end: number;
  isEmpty: boolean;
}

function parseSuffix(chars: string[], start: number): ParsedSuffix | null {
  const reader = new SymbolReader(chars, start);
  let quality: Marker | null = null;
  let markerText = '';
  for (const [marker, q] of QUALITY_MARKERS) {
    if (marker === 'ma' && reader.next('madd')) continue;
    if (reader.take(marker)) {
      quality = q;
      markerText = marker;
      break;
    }
  }
  const majorOver = (quality === 'minor' || quality === 'augmented') && reader.takeAny(MAJOR_MARKERS) !== null;
  let number = reader.takeAny(NUMBERS);
  if (number === null && !majorOver && ['Δ', '△', '^'].includes(markerText)) number = '7';
  if (majorOver && !['7', '9', '11', '13'].includes(number ?? '')) return null;
  const raisedFifth = number !== null && reader.peek() === '+' && !isDigit(reader.peek(1));
  if (raisedFifth) reader.position += 1;

  const pieces: GrammarPiece[] = [];
  if (raisedFifth) pieces.push({ ascii: '#5', display: `${SHARP}5`, meaning: [{ kind: 'alter', accidental: 1, degree: 5 }] });
  for (;;) {
    const piece = reader.readParentheses() ?? reader.readAlteration();
    if (!piece) break;
    pieces.push(piece);
  }

  const numberText = number === '69' ? '6/9' : (number ?? '');
  let ascii: string;
  let display: string;
  if (majorOver) {
    ascii = quality === 'minor' ? `m(maj${numberText})` : 'augmaj' + numberText;
    display = quality === 'minor' ? ascii : '+maj' + numberText;
  } else {
    ascii = (quality ? MARKER_ASCII[quality] : '') + numberText;
    display = (quality ? MARKER_DISPLAY[quality] : '') + numberText;
  }
  const structure: ChordStructure = {
    marker: quality,
    number: numberText === '' ? null : numberText,
    majorSeventh: majorOver,
    pieces: pieces.flatMap((p) => p.meaning),
  };
  return {
    structure,
    ascii: ascii + pieces.map((p) => p.ascii).join(''),
    display: display + pieces.map((p) => p.display).join(''),
    end: reader.position,
    isEmpty: quality === null && number === null && pieces.length === 0,
  };
}

export interface ChordReading {
  root: SpelledNote;
  bass: SpelledNote | null;
  /** What follows the root, normalised (ASCII): "m7b5", "13#11". */
  suffix: string;
  suffixDisplay: string;
  /** The name shown on a sheet: "C7♭9♭13", "Cm7", "A7(♯5,♯9)". */
  name: string;
  structure: ChordStructure;
}

const count = (text: string, c: string) => text.split(c).length - 1;

/** Reads a chord symbol. Null when the text isn't a well-formed symbol (`Cmaj8`, `Hm`, `Bb7(b9`). */
export function readChordSymbol(text: string): ChordReading | null {
  if (count(text, '(') !== count(text, ')')) return null;
  const known = parseTableChord(text);
  if (known) {
    const symbol = known.type.symbol;
    const parsed =
      symbol === ''
        ? { structure: { marker: null, number: null, majorSeventh: false, pieces: [] }, ascii: '', display: '', end: 0, isEmpty: true }
        : parseSuffix(Array.from(symbol), 0);
    if (!parsed || parsed.end !== Array.from(symbol).length) return null;
    return { root: known.root, bass: known.bass, suffix: symbol, suffixDisplay: known.type.display, name: spelledChordName(known), structure: parsed.structure };
  }

  const chars = Array.from(text);
  const first = chars[0];
  if (!first || !'ABCDEFG'.includes(first)) return null;
  let rootLength = 1;
  if (chars.length > 1 && ['#', SHARP, 'b', FLAT].includes(chars[1]!)) rootLength = 2;
  const root = parseSpelledNote(chars.slice(0, rootLength).join(''));
  const parsed = parseSuffix(chars, rootLength);
  if (!root || !parsed) return null;

  let bass: SpelledNote | null = null;
  if (parsed.end < chars.length) {
    const tail = chars.slice(parsed.end).join('');
    const m = /^\/([A-G](?:#|♯|b|♭)?)$/u.exec(tail);
    if (!m) return null;
    bass = parseSpelledNote(m[1]!);
  }
  if (parsed.isEmpty) return null;

  const bassAscii = bass ? '/' + formatNote(bass, true) : '';
  const table = parseTableChord(formatNote(root, true) + parsed.ascii + bassAscii);
  if (table) {
    return { root, bass, suffix: table.type.symbol, suffixDisplay: table.type.display, name: spelledChordName(table), structure: parsed.structure };
  }
  return {
    root,
    bass,
    suffix: parsed.ascii,
    suffixDisplay: parsed.display,
    name: formatNote(root) + parsed.display + (bass ? '/' + formatNote(bass) : ''),
    structure: parsed.structure,
  };
}

// MARK: - Chords (what key finding needs)

/** Named qualities: their typed suffix and intervals. */
const QUALITIES: Record<string, { intervals: number[]; family: ChordFamily }> = {
  '': { intervals: [0, 4, 7], family: 'major' },
  m: { intervals: [0, 3, 7], family: 'minor' },
  '7': { intervals: [0, 4, 7, 10], family: 'dominant' },
  maj7: { intervals: [0, 4, 7, 11], family: 'major' },
  m7: { intervals: [0, 3, 7, 10], family: 'minor' },
  dim: { intervals: [0, 3, 6], family: 'diminished' },
  dim7: { intervals: [0, 3, 6, 9], family: 'diminished' },
  m7b5: { intervals: [0, 3, 6, 10], family: 'diminished' },
  aug: { intervals: [0, 4, 8], family: 'augmented' },
  sus2: { intervals: [0, 2, 7], family: 'suspended' },
  sus4: { intervals: [0, 5, 7], family: 'suspended' },
  '7sus4': { intervals: [0, 5, 7, 10], family: 'dominant' },
  '6': { intervals: [0, 4, 7, 9], family: 'major' },
  m6: { intervals: [0, 3, 7, 9], family: 'minor' },
  add9: { intervals: [0, 2, 4, 7], family: 'major' },
  madd9: { intervals: [0, 2, 3, 7], family: 'minor' },
  '9': { intervals: [0, 2, 4, 7, 10], family: 'dominant' },
  maj9: { intervals: [0, 2, 4, 7, 11], family: 'major' },
  m9: { intervals: [0, 2, 3, 7, 10], family: 'minor' },
  'm(maj7)': { intervals: [0, 3, 7, 11], family: 'minor' },
  '6/9': { intervals: [0, 2, 4, 7, 9], family: 'major' },
  '11': { intervals: [0, 2, 5, 7, 10], family: 'dominant' },
  m11: { intervals: [0, 2, 3, 5, 7, 10], family: 'minor' },
  '13': { intervals: [0, 2, 4, 7, 9, 10], family: 'dominant' },
  '7b9': { intervals: [0, 1, 4, 7, 10], family: 'dominant' },
  '7#9': { intervals: [0, 3, 4, 7, 10], family: 'dominant' },
  '7#5': { intervals: [0, 4, 8, 10], family: 'dominant' },
  '7b5': { intervals: [0, 4, 6, 10], family: 'dominant' },
  '7alt': { intervals: [0, 1, 3, 4, 8, 10], family: 'dominant' },
  '9sus4': { intervals: [0, 2, 5, 7, 10], family: 'dominant' },
  'maj7#11': { intervals: [0, 4, 6, 7, 11], family: 'major' },
  '5': { intervals: [0, 7], family: 'power' },
};

const MINOR_FAMILY = new Set(['m', 'm7', 'm6', 'm9', 'm(maj7)', 'm11', 'madd9']);
const DIMINISHED_FAMILY = new Set(['dim', 'dim7', 'm7b5']);

/** A chord for key finding: root, the base quality's suffix and its pitch classes. */
export interface Chord {
  root: number;
  /** A named quality's suffix, or the plain quality an extended chord builds on. */
  quality: string;
  pitchClasses: Set<number>;
}

export function chordFromReading(reading: ChordReading): Chord {
  const root = spelledPitch(reading.root);
  const bass = reading.bass ? spelledPitch(reading.bass) : null;
  let quality: string;
  let intervals: number[];
  const named = QUALITIES[reading.suffix];
  if (named) {
    quality = reading.suffix;
    intervals = named.intervals;
  } else {
    const tones = structureTones(reading.structure);
    const family = structureFamily(reading.structure);
    const base: Record<ChordFamily, string> = {
      minor: 'm', dominant: '7', diminished: 'dim', augmented: 'aug', suspended: 'sus4', power: '5',
      major: tones.includes(11) ? 'maj7' : '', none: tones.includes(11) ? 'maj7' : '',
    };
    quality = base[family];
    intervals = [...new Set(tones.map((t) => t % 12))].sort((a, b) => a - b);
  }
  const pitchClasses = new Set(intervals.map((i) => pc(root + i)));
  if (bass !== null) pitchClasses.add(bass);
  return { root, quality, pitchClasses };
}

// MARK: - Key finding (Krumhansl-Kessler)

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: number[], b: number[]): number {
  const meanA = a.reduce((s, x) => s + x, 0) / a.length;
  const meanB = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < a.length; i++) {
    const da = a[i]! - meanA;
    const db = b[i]! - meanB;
    num += da * db;
    sa += da * da;
    sb += db * db;
  }
  const den = Math.sqrt(sa * sb);
  return den > 0 ? num / den : 0;
}

function scoredKeys(weights: number[]): { key: MusicalKey; score: number }[] {
  const lowest = Math.min(...weights);
  const highest = Math.max(...weights);
  if (!(highest - lowest > 1e-9)) return [];
  return ALL_KEYS.map((key) => {
    const profile = key.mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE;
    const rotated = Array.from({ length: 12 }, (_, i) => profile[pc(i - key.tonic)]!);
    return { key, score: correlation(weights, rotated) };
  }).sort((a, b) => b.score - a.score);
}

/** Keys from most to least likely for chords with their lengths in beats. */
export function rankKeys(chords: { chord: Chord; beats: number }[]): MusicalKey[] {
  if (chords.length === 0) return [];
  const weights = new Array<number>(12).fill(0);
  for (const { chord, beats } of chords) {
    for (const p of chord.pitchClasses) weights[p]! += beats;
    weights[chord.root]! += beats * 0.5;
  }
  const scored = scoredKeys(weights);
  const total = chords.reduce((s, c) => s + c.beats, 0);
  for (const entry of scored) {
    const tonicBeats = chords
      .filter(
        (c) =>
          c.chord.root === entry.key.tonic &&
          MINOR_FAMILY.has(c.chord.quality) === (entry.key.mode === 'minor') &&
          !DIMINISHED_FAMILY.has(c.chord.quality),
      )
      .reduce((s, c) => s + c.beats, 0);
    entry.score += (0.3 * tonicBeats) / Math.max(total, 1);
  }
  // Stable, as Swift's sort of an already sorted list by score is.
  return scored
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((e) => e.key);
}

/** "G", "Bbm", "F# minor", "E♭ major". Null for a value it can't read. */
export function parseKey(text: string): MusicalKey | null {
  const m = /^([A-Ga-g])\s*([#b♯♭]?)\s*([A-Za-z]*)$/u.exec(text.trim());
  if (!m) return null;
  const parsed = parsePitch(m[1]!.toUpperCase() + m[2]!);
  if (!parsed) return null;
  const mode = m[3]!;
  const lower = mode === 'M' ? 'major' : mode.toLowerCase();
  if (['', 'major', 'maj'].includes(lower)) return { tonic: parsed.pitch, mode: 'major' };
  if (['m', 'min', 'minor'].includes(lower)) return { tonic: parsed.pitch, mode: 'minor' };
  return null;
}
