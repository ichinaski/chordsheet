/// <reference types="node" />
// The link ChordWave opens ChordSheet with (docs/INTEGRATION.md): its sheet text, as timelineToSheetDraft
// writes it, must open with no issues, and every chord quality ChordWave can name must read.

import { expect, test } from 'vitest';
import { parseSheet } from '../src/model/parser';
import { buildHash, decodeText, encodeText, parseHash } from '../src/model/share';
import { splitSheetText } from '../src/model/text';

// ChordWave's QUALITY_SUFFIX (src/model/chord.ts there), without N.C.
const SUFFIXES = [
  '', 'm', '7', 'maj7', 'm7', 'dim', 'dim7', 'm7b5', 'aug', 'sus2', 'sus4', '7sus4', '6', 'm6', 'add9', 'madd9',
  '9', 'maj9', 'm9', 'm(maj7)', '6/9', '11', 'm11', '13', '7b9', '7#9', '7#5', '7b5', '7alt', '9sus4', 'maj7#11', '5',
];

const rows = (root: string, bass = '') => {
  const bars = SUFFIXES.map((s) => `${root}${s}${bass}`);
  const lines: string[] = [];
  for (let i = 0; i < bars.length; i += 4) lines.push(`| ${bars.slice(i, i + 4).join(' | ')} |`);
  return lines.join('\n');
};

const CHORDWAVE_TEXT = [
  'Title: My Recording',
  'Key: Bbm',
  'Tempo: 120',
  '',
  '[Intro]',
  rows('Bb'),
  '[Verse]',
  rows('F#', '/C#'),
  '| N.C. | % | G D | C |',
  '',
].join('\n');

test('a ChordWave sheet opens with no issues', () => {
  const split = splitSheetText(CHORDWAVE_TEXT);
  expect(split.details).toEqual({ title: 'My Recording', key: { tonic: 10, mode: 'minor' } });
  expect(split.body.startsWith('[Intro]')).toBe(true);
  expect(parseSheet(split.body).issues).toEqual([]);
});

test('a ChordWave link round-trips', async () => {
  const hash = buildHash(await encodeText(CHORDWAVE_TEXT), 2, { chordsAs: 'roman' });
  expect(hash).toMatch(/^#s=1\.[A-Za-z0-9_-]+&t=2&style=chordsAs:roman$/);
  const link = parseHash(hash);
  expect(link.transpose).toBe(2);
  expect(link.style).toEqual({ chordsAs: 'roman' });
  expect(await decodeText(link.data!)).toEqual({ ok: true, text: CHORDWAVE_TEXT });
});
