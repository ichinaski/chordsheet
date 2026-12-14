// The sheets kept in this browser, for the Recent list. Each sheet is a small text, so localStorage holds
// hundreds: an index of summaries (`chordsheet.sheets`) and one entry per sheet (`chordsheet.sheet.<id>`).
// Browsers may clear this storage (Safari after a week without a visit), so a .chordsheet file is the backup.
// Each tab remembers its sheet in sessionStorage, so a reload reopens the same one.

import { cleanOverrides, type SheetStyleOverrides } from '../model/style';
import { composeSheetText, splitSheetText } from '../model/text';

export interface StoredSheet {
  text: string;
  transpose: number;
  style: SheetStyleOverrides;
}

export interface SheetSummary {
  id: string;
  title: string;
  artist: string;
  /** Last edited, in milliseconds since 1970. */
  updatedAt: number;
  /** Last opened or edited: the Recent order. */
  openedAt: number;
}

const INDEX_KEY = 'chordsheet.sheets';
const ENTRY_PREFIX = 'chordsheet.sheet.';
const CURRENT_KEY = 'chordsheet.current';
/** The one sheet kept before the library; moved into it on first use. */
const LEGACY_KEY = 'chordsheet.lastSheet';

function local(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function read(storage: Storage | null, key: string): unknown {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** False when the browser refuses (private mode, or full). */
function write(storage: Storage | null, key: string, value: unknown): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function newSheetId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function toStored(value: unknown): StoredSheet | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { text?: unknown; transpose?: unknown; style?: unknown };
  if (typeof v.text !== 'string') return null;
  const transpose = Number(v.transpose ?? 0);
  return { text: v.text, transpose: Number.isFinite(transpose) ? transpose : 0, style: cleanOverrides(v.style) };
}

function readIndex(): SheetSummary[] {
  const raw = read(local(), INDEX_KEY);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (s): s is SheetSummary =>
        !!s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.artist === 'string' && typeof s.updatedAt === 'number',
    )
    .map((s) => ({ ...s, openedAt: typeof s.openedAt === 'number' ? s.openedAt : s.updatedAt }));
}

function writeIndex(index: SheetSummary[]): boolean {
  return write(local(), INDEX_KEY, index);
}

/** Moves the sheet kept before the library into it, once. */
function migrate(): void {
  const storage = local();
  if (!storage) return;
  let legacy: StoredSheet | null = null;
  try {
    if (storage.getItem(LEGACY_KEY) === null) return;
    legacy = toStored(read(storage, LEGACY_KEY));
  } catch {
    return;
  }
  if (legacy && legacy.text.trim() !== '' && findSheet(legacy) === null) {
    saveSheet(newSheetId(), legacy);
  }
  try {
    storage.removeItem(LEGACY_KEY);
  } catch {
    // Not removed: tried again next time, and the copy above is found then.
  }
}

/** The kept sheets, most recently opened or edited first. */
export function listSheets(): SheetSummary[] {
  migrate();
  return readIndex().sort((a, b) => b.openedAt - a.openedAt);
}

/** When a kept sheet was last saved, from any tab; null when it isn't kept. */
export function sheetUpdatedAt(id: string): number | null {
  return readIndex().find((s) => s.id === id)?.updatedAt ?? null;
}

/** Moves a sheet to the top of the Recent list without counting as an edit. */
export function markOpened(id: string, now = Date.now()): void {
  const index = readIndex();
  const entry = index.find((s) => s.id === id);
  if (!entry) return;
  entry.openedAt = now;
  writeIndex(index);
}

export function loadSheet(id: string): StoredSheet | null {
  return toStored(read(local(), ENTRY_PREFIX + id));
}

/**
 * Keeps a sheet; the list shows the title and artist from its header lines. An empty sheet isn't kept (and
 * leaves the list). False when the browser refused to store it.
 */
export function saveSheet(id: string, sheet: StoredSheet, now = Date.now()): boolean {
  if (sheet.text.trim() === '') {
    deleteSheet(id);
    return true;
  }
  if (!write(local(), ENTRY_PREFIX + id, { text: sheet.text, transpose: sheet.transpose, style: sheet.style })) return false;
  const index = readIndex().filter((s) => s.id !== id);
  const { details } = splitSheetText(sheet.text);
  index.push({ id, title: (details.title ?? '').trim(), artist: (details.artist ?? '').trim(), updatedAt: now, openedAt: now });
  return writeIndex(index);
}

export function deleteSheet(id: string): void {
  const storage = local();
  try {
    storage?.removeItem(ENTRY_PREFIX + id);
  } catch {
    // Nothing to do.
  }
  const index = readIndex();
  const next = index.filter((s) => s.id !== id);
  if (next.length !== index.length) writeIndex(next);
}

/** The text as the app reads it back (header lines into fields and out again), so a link or reload matches. */
function normalized(text: string): string {
  const { details, body } = splitSheetText(text);
  return composeSheetText({ title: details.title ?? '', artist: details.artist ?? '', notes: details.notes ?? '', key: details.key ?? null }, body);
}

function sameSheet(a: StoredSheet, b: StoredSheet): boolean {
  return normalized(a.text) === normalized(b.text) && a.transpose === b.transpose && JSON.stringify(cleanOverrides(a.style)) === JSON.stringify(cleanOverrides(b.style));
}

/** The id of a kept sheet with exactly this content, so opening the same link or file twice doesn't add it twice. */
export function findSheet(sheet: StoredSheet, preferId?: string | null): string | null {
  if (preferId) {
    const preferred = loadSheet(preferId);
    if (preferred && sameSheet(preferred, sheet)) return preferId;
  }
  for (const summary of readIndex()) {
    const kept = loadSheet(summary.id);
    if (kept && sameSheet(kept, sheet)) return summary.id;
  }
  return null;
}

/** This tab's sheet. */
export function currentSheetId(): string | null {
  try {
    return session()?.getItem(CURRENT_KEY) ?? null;
  } catch {
    return null;
  }
}

export function setCurrentSheetId(id: string): void {
  try {
    session()?.setItem(CURRENT_KEY, id);
  } catch {
    // Not kept: a reload opens the most recent sheet instead.
  }
}

/** Asks the browser not to clear the kept sheets when space runs low (Chrome and Firefox). Asked once. */
let persistAsked = false;
export function askPersistentStorage(): void {
  if (persistAsked) return;
  persistAsked = true;
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Not available.
  }
}
