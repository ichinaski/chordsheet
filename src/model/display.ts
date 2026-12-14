// How the sheet shows chord symbols: as typed, transposed, as Roman numerals counted from the song key, and
// with the style's major seventh and minor spelling. The text keeps what was typed. A port of Holst's
// SheetChordDisplay.swift and SheetChordGeometry.swift.

import { RAISED_RISE, type SheetTuning } from './metrics';
import {
  keyNoteName,
  pc,
  pitchName,
  rankKeys,
  romanName,
  transposeKey,
  type Chord,
  type MusicalKey,
  type Spelling,
} from './music';
import type { BarItem, SheetSong } from './sheet';
import { majorSeventhSymbol, minorSymbol, type SheetChordsAs, type SheetMajorSeventh, type SheetMinor } from './style';

/**
 * A chord as it is drawn, in order: `base` on the line (the root letter; a Roman numeral with its accidental
 * and quality), the root's `accidental`, the `quality` (m ° ø + dim aug) on the line, `raised` smaller and
 * lifted, and the `bass` ("/D").
 */
export interface ChordParts {
  base: string;
  accidental: string;
  quality: string;
  raised: string;
  bass: string;
}

export const plainParts = (p: ChordParts) => p.base + p.accidental + p.quality + p.raised + p.bass;
const parts = (base: string, rest: Partial<ChordParts> = {}): ChordParts => ({ base, accidental: '', quality: '', raised: '', bass: '', ...rest });

/** What a bar item shows: the chord name, N.C., nothing for continuing slashes, or the token as typed. */
export function itemText(item: BarItem): string {
  switch (item.kind.type) {
    case 'chord':
      return item.kind.name;
    case 'noChord':
      return 'N.C.';
    case 'continuation':
      return '';
    case 'invalid':
      return item.text;
  }
}

export interface ChordDisplayOptions {
  transpose: number;
  chordsAs: SheetChordsAs;
  /** The song key, or without one a working key read from the sheet's chords. */
  key: MusicalKey | null;
  majorSeventh: SheetMajorSeventh;
  minor: SheetMinor;
}

export const PLAIN_DISPLAY: ChordDisplayOptions = { transpose: 0, chordsAs: 'letters', key: null, majorSeventh: 'maj7', minor: 'm' };

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SIGN: Record<string, number> = { '♭': -1, '♯': 1 };

/** A note name at `start`: a letter and up to two flats or sharps. */
function readNote(chars: string[], start: number): { pitch: number; accidental: number; length: number } | null {
  const natural = NATURAL[chars[start] ?? ''];
  if (natural === undefined) return null;
  let accidental = 0;
  let length = 1;
  while (start + length < chars.length && length <= 2) {
    const step = SIGN[chars[start + length]!];
    if (step === undefined) break;
    accidental += step;
    length++;
  }
  return { pitch: natural + accidental, accidental, length };
}

export class ChordDisplay {
  constructor(readonly options: ChordDisplayOptions = PLAIN_DISPLAY) {}

  get displayKey(): MusicalKey | null {
    return this.options.key ? transposeKey(this.options.key, this.options.transpose) : null;
  }

  get isRoman(): boolean {
    return this.options.chordsAs === 'roman' && this.displayKey !== null;
  }

  text(item: BarItem): string {
    return plainParts(this.parts(item));
  }

  parts(item: BarItem): ChordParts {
    if (item.kind.type !== 'chord') return parts(itemText(item));
    return this.transformParts(item.kind.name);
  }

  transform(name: string): string {
    return plainParts(this.transformParts(name));
  }

  transformParts(name: string): ChordParts {
    const { transpose, chordsAs, minor } = this.options;
    const chars = Array.from(name);
    const root = readNote(chars, 0);
    if (!root) return parts(name);
    let suffix = chars.slice(root.length).join('');
    let bass: { pitch: number; accidental: number; text: string } | null = null;
    const slash = suffix.lastIndexOf('/');
    if (slash >= 0) {
      const bassText = suffix.slice(slash + 1);
      const bassChars = Array.from(bassText);
      const found = readNote(bassChars, 0);
      if (found && found.length === bassChars.length) {
        bass = { pitch: found.pitch, accidental: found.accidental, text: bassText };
        suffix = suffix.slice(0, slash);
      }
    }
    const roman = chordsAs === 'roman' && this.displayKey !== null;
    // Spelling alone never respells a note: only a transposed sheet or Roman numerals do.
    const keepsNotes = transpose === 0 && !roman;
    const rootText = keepsNotes ? chars.slice(0, root.length).join('') : this.spell(root.pitch, root.accidental);
    const bassText = bass ? '/' + (keepsNotes ? bass.text : this.spell(bass.pitch, bass.accidental)) : '';
    const spelled = this.spellSuffix(suffix);
    // The quality marker stays on the line; the rest is raised.
    let marker = '';
    const markers = [minorSymbol(minor), '°', 'ø', '+', ...(roman ? [] : ['dim', 'aug'])];
    for (const symbol of markers) {
      if (spelled.startsWith(symbol) && !spelled.startsWith('maj')) {
        marker = symbol;
        break;
      }
    }
    const rest = Array.from(spelled).slice(Array.from(marker).length).join('');
    if (!roman) {
      const rootChars = Array.from(rootText);
      return parts(rootChars[0] ?? '', { accidental: rootChars.slice(1).join(''), quality: marker, raised: rest, bass: bassText });
    }
    let numeral = rootText;
    if ([minorSymbol(minor), '°', 'ø'].includes(marker)) {
      numeral = numeral.toLowerCase();
      if (marker === minorSymbol(minor)) marker = '';
    }
    return parts(numeral + marker, { raised: rest, bass: bassText });
  }

  /** A display name's suffix with the style's major and minor spelling; the rest stays as typed. */
  spellSuffix(suffix: string): string {
    const { majorSeventh, minor } = this.options;
    let rest = suffix;
    let out = '';
    if (rest.startsWith('m') && !rest.startsWith('maj')) {
      out += minorSymbol(minor);
      rest = rest.slice(1);
      // CmMaj7 is m(maj7): without the maj spelling the parentheses go (C−Δ7).
      const match = majorSeventh !== 'maj7' ? /^\(maj(\d+)\)/.exec(rest) : null;
      if (match) {
        out += majorSeventhSymbol(majorSeventh) + match[1];
        rest = rest.slice(match[0].length);
      }
    } else if (rest.startsWith('+maj')) {
      out += '+';
      rest = rest.slice(1);
    }
    if (rest.startsWith('maj')) {
      // "maj" keeps its number; Δ and M take it as typed (maj7 is Δ7).
      out += majorSeventh === 'maj7' ? 'maj' : majorSeventhSymbol(majorSeventh);
      rest = rest.slice(3);
    }
    return out + rest;
  }

  private spell(pitch: number, typedAccidental: number): string {
    const { transpose, chordsAs, key } = this.options;
    const shifted = pc(pitch + transpose);
    // Numbers count from the key as typed, so a transposed sheet keeps them.
    if (chordsAs === 'roman' && key) return romanName(key, pc(pitch), pitch - typedAccidental);
    const displayKey = this.displayKey;
    if (displayKey) return keyNoteName(displayKey, shifted);
    const spelling: Spelling | null = typedAccidental < 0 ? 'flats' : typedAccidental > 0 ? 'sharps' : null;
    return pitchName(shifted, spelling);
  }
}

/** The key finder's first choice for a sheet's chords, weighted by their beats. */
export function workingKey(song: SheetSong): MusicalKey | null {
  const chords: { chord: Chord; beats: number }[] = [];
  for (const section of song.sections) {
    for (const row of section.rows) {
      for (const bar of row.bars) {
        if (bar.content.type !== 'items') continue;
        for (const item of bar.content.items) {
          if (item.kind.type === 'chord') chords.push({ chord: item.kind.chord, beats: Math.max(1, item.beats) });
        }
      }
    }
  }
  return rankKeys(chords)[0] ?? null;
}

// MARK: - Geometry

export interface PartSizes {
  accidental: number;
  raised: number;
  /** A slash chord's chord, bass and slash. */
  slashChord: number;
}

/** The sizes in a busy bar: the raised part and slash chords shrink toward `floor` by `busy` (0 to 1). */
export function busySizes(sizes: PartSizes, busy: number, floor: number): PartSizes {
  if (!(busy > 0)) return sizes;
  const toward = (size: number) => size - busy * Math.max(0, size - floor);
  return { accidental: sizes.accidental, raised: toward(sizes.raised), slashChord: toward(sizes.slashChord) };
}

export interface PlacedPart {
  text: string;
  /** Size against the chord. */
  size: number;
  x: number;
  rise: number;
}

export interface SlashStroke {
  bottomX: number;
  bottom: number;
  topX: number;
  top: number;
  width: number;
}

/** Where a chord's parts sit, in em of the chord font: x from the chord's left edge, rise up from its baseline. */
export interface ChordGeometry {
  parts: PlacedPart[];
  width: number;
  slash: SlashStroke | null;
}

/**
 * Places a chord's parts. A slash chord reads like a fraction: the chord and its bass at one smaller size,
 * the chord's top at the capitals and the bass below the line after a slash.
 */
export function placeChord(
  p: ChordParts,
  sizes: PartSizes,
  tuning: SheetTuning,
  capHeight: number,
  depth: number,
  bearing: (text: string) => number,
  width: (text: string) => number,
): ChordGeometry {
  const placed: PlacedPart[] = [];
  const add = (text: string, size: number, at: number, rise = 0) => {
    if (text === '') return 0;
    placed.push({ text, size, x: at, rise });
    return width(text) * size;
  };
  const slashed = p.bass !== '';
  const scale = slashed ? sizes.slashChord : 1;
  const lift = (1 - scale) * capHeight;
  let x = add(p.base, scale, 0, lift);
  x += add(p.accidental, scale * sizes.accidental, x, lift + scale * (1 - sizes.accidental) * capHeight);
  x += add(p.quality, scale, x, lift);
  let end = x + add(p.raised, scale * sizes.raised, x, lift + scale * RAISED_RISE);
  let slash: SlashStroke | null = null;
  if (slashed) {
    const note = p.bass.startsWith('/') ? p.bass.slice(1) : p.bass;
    // The slash runs steeply from a little below the bass's baseline, its foot tucked under the chord's end,
    // to a little above the bass's capitals; the bass tucks under it. Its foot stops at `depth`.
    const overhang = 0.1 * scale;
    const stroke = 0.075 * scale;
    const bottom = -Math.min(overhang, Math.max(0, depth));
    const top = scale * capHeight + overhang / 2;
    const run = tuning.slashSlant * (top - bottom);
    const clear = (part: PlacedPart) =>
      part.x + (width(part.text) - bearing(part.text)) * part.size + stroke - tuning.slashSlant * (part.rise - bottom);
    const bottomX = placed.map(clear).reduce((a, b) => Math.max(a, b), stroke / 2);
    const topX = bottomX + run;
    slash = { bottomX, bottom, topX, top, width: stroke };
    const bassX = topX - run * tuning.bassTuck + stroke;
    end = Math.max(end, topX + stroke / 2, bassX + add(note, scale, bassX));
  }
  return { parts: placed, width: end, slash };
}
