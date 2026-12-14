// The .chordsheet file: a small JSON document with the sheet's full text (header lines and body), its
// transposition and its own settings. Opening also takes plain text (.txt), read as the sheet's text.

import { clampTranspose, cleanOverrides, type SheetStyleOverrides } from './style';
import { normalizeLineBreaks } from './text';

export const SHEET_FILE_EXTENSION = 'chordsheet';
export const SHEET_FILE_FORMAT = 'chordsheet';
export const SHEET_FILE_VERSION = 1;
/** A sheet is a few KB; anything far larger isn't one. */
export const MAX_SHEET_FILE_BYTES = 1_000_000;

export interface SheetFileContent {
  text: string;
  transpose: number;
  style: SheetStyleOverrides;
}

export type SheetFileResult = ({ ok: true; kind: 'chordsheet' | 'text' } & SheetFileContent) | { ok: false; error: string };

export function writeSheetFile(content: SheetFileContent): string {
  const file = {
    format: SHEET_FILE_FORMAT,
    version: SHEET_FILE_VERSION,
    text: content.text,
    transpose: clampTranspose(content.transpose),
    style: cleanOverrides(content.style),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function readSheetFile(raw: string): SheetFileResult {
  const trimmed = raw.replace(/^﻿/, '').trimStart();
  if (trimmed.startsWith('{')) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      json = null;
    }
    if (json && typeof json === 'object' && (json as { format?: unknown }).format === SHEET_FILE_FORMAT) {
      const file = json as { version?: unknown; text?: unknown; transpose?: unknown; style?: unknown };
      const version = Number(file.version);
      if (!Number.isInteger(version) || version < 1) return { ok: false, error: 'This .chordsheet file is damaged.' };
      if (version > SHEET_FILE_VERSION) return { ok: false, error: 'This sheet was saved by a newer ChordSheet. Reload the page to update.' };
      if (typeof file.text !== 'string') return { ok: false, error: 'This .chordsheet file is damaged.' };
      const transpose = Number(file.transpose ?? 0);
      return {
        ok: true,
        kind: 'chordsheet',
        text: normalizeLineBreaks(file.text),
        transpose: clampTranspose(Number.isFinite(transpose) ? transpose : 0),
        style: cleanOverrides(file.style),
      };
    }
  }
  if (raw.includes('\u0000')) return { ok: false, error: 'That file isn’t a sheet.' };
  return { ok: true, kind: 'text', text: normalizeLineBreaks(raw.replace(/^﻿/, '')), transpose: 0, style: {} };
}
