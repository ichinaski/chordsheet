/// <reference types="node" />
// The browser library behind the Recent list, and the .chordsheet file.

import { beforeEach, describe, expect, test } from 'vitest';
import { currentSheetId, deleteSheet, findSheet, listSheets, loadSheet, markOpened, saveSheet, setCurrentSheetId } from '../src/state/library';
import { MAX_SHEET_FILE_BYTES, readSheetFile, writeSheetFile } from '../src/model/sheetFile';

class MemoryStorage {
  items = new Map<string, string>();
  full = false;
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.full) throw new Error('QuotaExceededError');
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

let local: MemoryStorage;
beforeEach(() => {
  local = new MemoryStorage();
  (globalThis as { window?: unknown }).window = { localStorage: local, sessionStorage: new MemoryStorage() };
});

const sheet = (text: string, transpose = 0) => ({ text, transpose, style: {} });

describe('library', () => {
  test('keeps sheets, newest first, with title and artist from the header lines', () => {
    saveSheet('a', sheet('Title: First\nArtist: One\n\n| C |'), 1000);
    saveSheet('b', sheet('Title: Second\n\n| G |'), 2000);
    expect(listSheets().map((s) => [s.id, s.title, s.artist])).toEqual([
      ['b', 'Second', ''],
      ['a', 'First', 'One'],
    ]);
    saveSheet('a', sheet('Title: First again\n\n| C |'), 3000);
    expect(listSheets().map((s) => s.title)).toEqual(['First again', 'Second']);
    expect(loadSheet('a')?.text).toBe('Title: First again\n\n| C |');
  });

  test('opening moves a sheet up without changing when it was edited', () => {
    saveSheet('a', sheet('Title: A\n\n| C |'), 1000);
    saveSheet('b', sheet('Title: B\n\n| C |'), 2000);
    markOpened('a', 3000);
    expect(listSheets().map((s) => [s.id, s.updatedAt])).toEqual([
      ['a', 1000],
      ['b', 2000],
    ]);
  });

  test('an emptied sheet leaves the list', () => {
    saveSheet('a', sheet('| C |'));
    saveSheet('a', sheet('  \n'));
    expect(listSheets()).toEqual([]);
    expect(loadSheet('a')).toBeNull();
  });

  test('delete removes the entry and the summary', () => {
    saveSheet('a', sheet('| C |'));
    saveSheet('b', sheet('| D |'));
    deleteSheet('a');
    expect(listSheets().map((s) => s.id)).toEqual(['b']);
    expect(loadSheet('a')).toBeNull();
  });

  test('finds a sheet with the same content, preferring the given one', () => {
    saveSheet('a', sheet('| C |'));
    saveSheet('b', sheet('| C |', 2));
    saveSheet('c', sheet('| C |', 2));
    expect(findSheet(sheet('| C |', 2), 'c')).toBe('c');
    expect(findSheet(sheet('| C |'), 'c')).toBe('a');
    expect(findSheet(sheet('| D |'))).toBeNull();
  });

  test('matches a sheet as the app reads it back after a reload', () => {
    saveSheet('a', sheet('Title: A\n\n\n| C |'));
    expect(findSheet(sheet('Title: A\n\n| C |'))).toBe('a');
  });

  test('moves the sheet kept before the library into it', () => {
    local.setItem('chordsheet.lastSheet', JSON.stringify({ text: 'Title: Old\n\n| C |', transpose: 1, style: {} }));
    const list = listSheets();
    expect(list.map((s) => s.title)).toEqual(['Old']);
    expect(loadSheet(list[0]!.id)?.transpose).toBe(1);
    expect(local.getItem('chordsheet.lastSheet')).toBeNull();
    expect(listSheets()).toHaveLength(1);
  });

  test('reports a full storage', () => {
    local.full = true;
    expect(saveSheet('a', sheet('| C |'))).toBe(false);
  });

  test('the tab remembers its sheet', () => {
    expect(currentSheetId()).toBeNull();
    setCurrentSheetId('x');
    expect(currentSheetId()).toBe('x');
  });
});

describe('.chordsheet file', () => {
  test('round-trips text, transposition and settings', () => {
    const written = writeSheetFile({ text: 'Title: Song\n\n| C | G |', transpose: -2, style: { minor: 'minus' } });
    expect(JSON.parse(written)).toMatchObject({ format: 'chordsheet', version: 1 });
    expect(readSheetFile(written)).toEqual({ ok: true, kind: 'chordsheet', text: 'Title: Song\n\n| C | G |', transpose: -2, style: { minor: 'minus' } });
  });

  test('reads plain text as the sheet', () => {
    expect(readSheetFile('﻿Title: T\r\n\r\n| C |')).toEqual({ ok: true, kind: 'text', text: 'Title: T\n\n| C |', transpose: 0, style: {} });
  });

  test('refuses newer, damaged and binary files', () => {
    expect(readSheetFile(JSON.stringify({ format: 'chordsheet', version: 2, text: '' })).ok).toBe(false);
    expect(readSheetFile(JSON.stringify({ format: 'chordsheet', version: 1 })).ok).toBe(false);
    expect(readSheetFile('PK\u0003\u0004\u0000').ok).toBe(false);
  });

  test('drops unknown settings and clamps the transposition', () => {
    const read = readSheetFile(JSON.stringify({ format: 'chordsheet', version: 1, text: '| C |', transpose: 40, style: { bogus: 1 } }));
    expect(read.ok && [read.transpose, read.style]).toEqual([11, {}]);
    expect(MAX_SHEET_FILE_BYTES).toBeGreaterThan(10_000);
  });
});
