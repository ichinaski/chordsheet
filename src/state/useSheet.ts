// The sheet being edited: details, body, transposition and its own layout values, plus the user's defaults.
// The sheet lives in the link (see model/share.ts): edits update the address bar about 500 ms after the last
// change with history.replaceState, so a reload keeps the work and a bookmark is a saved sheet. When the page
// is hidden, a pending update is written at once, uncompressed. Every sheet is also kept in the browser's
// library (state/library.ts) for the Recent list; the app opens on this tab's sheet, or the most recent one.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChordDisplay, workingKey } from '../model/display';
import { keysEqual, type MusicalKey } from '../model/music';
import { layoutSheet, type PaperSize, type SheetLayoutResult } from '../model/pages';
import { parseSheet } from '../model/parser';
import { buildHash, decodeText, encodeText, encodeTextPlain, parseHash } from '../model/share';
import type { SheetIssue, SheetParseResult } from '../model/sheet';
import {
  cleanOverrides,
  clampTranspose,
  clearOverride,
  differing,
  likelyPaper,
  resolveStyle,
  setOverride,
  type SheetSetting,
  type SheetStyle,
  type SheetStyleOverrides,
} from '../model/style';
import { composeSheetText, splitSheetText, type SheetDetails } from '../model/text';
import {
  askPersistentStorage,
  currentSheetId,
  deleteSheet as deleteKeptSheet,
  findSheet,
  listSheets,
  loadSheet,
  markOpened,
  newSheetId,
  saveSheet,
  setCurrentSheetId,
  sheetUpdatedAt,
  type StoredSheet,
} from './library';

export interface SheetDoc {
  details: SheetDetails;
  body: string;
  transpose: number;
  style: SheetStyleOverrides;
}

export const EMPTY_DOC: SheetDoc = { details: { title: '', artist: '', notes: '', key: null }, body: '', transpose: 0, style: {} };

const DEFAULTS_KEY = 'chordsheet.defaults';
export const URL_UPDATE_DELAY_MS = 500;
/** Issues and preview marks wait for a pause in typing, so a chord half typed doesn't flash red. */
export const ISSUES_DELAY_MS = 600;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readJSON(key: string): unknown {
  try {
    const raw = storage()?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full: the link still keeps the sheet.
  }
}

/** A document from a full text (header lines and body). */
export function docFromText(text: string, transpose = 0, style: SheetStyleOverrides = {}): SheetDoc {
  const split = splitSheetText(text);
  return {
    details: { title: split.details.title ?? '', artist: split.details.artist ?? '', notes: split.details.notes ?? '', key: split.details.key ?? null },
    body: split.body,
    transpose: clampTranspose(transpose),
    style: cleanOverrides(style),
  };
}

export function docText(doc: SheetDoc): string {
  return composeSheetText(doc.details, doc.body);
}

export function isEmptyDoc(doc: SheetDoc): boolean {
  return docText(doc).trim() === '';
}

export function storedSheet(doc: SheetDoc): StoredSheet {
  return { text: docText(doc), transpose: doc.transpose, style: doc.style };
}

function docFromStored(stored: StoredSheet): SheetDoc {
  return docFromText(stored.text, stored.transpose, stored.style);
}

/** The sheet to open without a link: this tab's, else the most recent, else a new empty one. */
function startingSheet(): { id: string; doc: SheetDoc } {
  const tab = currentSheetId();
  const tabSheet = tab ? loadSheet(tab) : null;
  if (tab && tabSheet) return { id: tab, doc: docFromStored(tabSheet) };
  for (const recent of listSheets()) {
    const kept = loadSheet(recent.id);
    if (kept) return { id: recent.id, doc: docFromStored(kept) };
  }
  return { id: newSheetId(), doc: EMPTY_DOC };
}

export interface SheetState {
  doc: SheetDoc;
  parse: SheetParseResult;
  /** Issues as shown: updated a moment after typing stops. */
  shownIssues: SheetIssue[];
  marksSettled: boolean;
  style: SheetStyle;
  /** What the controls show: letters while there is no key to count numerals from. */
  shownStyle: SheetStyle;
  defaults: SheetStyleOverrides;
  display: ChordDisplay;
  suggestedKey: MusicalKey | null;
  layout: SheetLayoutResult;
  paper: PaperSize;
  linkError: string | null;
  /** Set once when the browser refuses to keep the sheet (private mode, or full). */
  storageError: string | null;
  /** A message for the user, such as an edit kept as a copy. */
  notice: string | null;
  loaded: boolean;
  /** The id of this sheet in the browser's library. */
  sheetId: string;
  setBody(body: string): void;
  setDetails(details: Partial<SheetDetails>): void;
  setTranspose(value: number): void;
  setStyle<K extends SheetSetting>(setting: K, value: SheetStyle[K]): void;
  useDefault(setting: SheetSetting): void;
  useDefaults(): void;
  /** The sheet's own values that Save as Defaults would change, by name. */
  defaultsToSave: SheetStyleOverrides;
  saveAsDefaults(): void;
  /** Replaces this sheet's content (Load Example). */
  replaceDoc(doc: SheetDoc): void;
  /** Starts a new, empty sheet; the current one stays in the library. */
  newSheet(): void;
  /** Opens a sheet kept in the library. False when it's gone. */
  openSheet(id: string): boolean;
  /** Opens a sheet from a file: kept in the library (once, if it is already there) and shown. */
  openDoc(doc: SheetDoc): void;
  /** Removes a sheet from the library; removing the open one starts a new sheet. */
  deleteSheet(id: string): void;
  /** Writes a pending link update now. */
  flushLink(): Promise<void>;
  clearLinkError(): void;
  clearStorageError(): void;
  clearNotice(): void;
}

export function useSheet(fontsReady: boolean): SheetState {
  const [doc, setDoc] = useState<SheetDoc>(EMPTY_DOC);
  const [defaults, setDefaults] = useState<SheetStyleOverrides>(() => cleanOverrides(readJSON(DEFAULTS_KEY)));
  const [loaded, setLoaded] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const storageWarned = useRef(false);
  const [sheetId, setSheetId] = useState('');
  const idRef = useRef('');
  // When this tab last saw its sheet saved. If another tab saves it in between, this tab's next edit goes to a
  // copy instead of overwriting the other tab's work.
  const baseRef = useRef<number | null>(null);
  const lastHash = useRef<string | null>(null);
  // A sheet just opened (from the library, a link or a file) is already kept, so it isn't written again (and
  // doesn't move up the Recent list) until it is edited. After a damaged link, the link stays in the address
  // bar until then, so it can be seen and retried.
  const opened = useRef<{ doc: SheetDoc; damaged: boolean } | null>(null);

  const show = useCallback((id: string, next: SheetDoc, damaged = false) => {
    idRef.current = id;
    setSheetId(id);
    setCurrentSheetId(id);
    markOpened(id);
    baseRef.current = sheetUpdatedAt(id);
    opened.current = { doc: next, damaged };
    setDoc(next);
  }, []);

  /** Keeps a sheet that came from outside (link or file), reusing the library's copy when it has one. */
  const keep = useCallback((next: SheetDoc): string => {
    const stored = storedSheet(next);
    const found = findSheet(stored, currentSheetId());
    if (found) return found;
    const id = newSheetId();
    saveSheet(id, stored);
    return id;
  }, []);

  // Opening: the link's sheet, or this tab's sheet from the library, or the most recent one.
  const loadHash = useCallback(
    async (hash: string, initial: boolean) => {
      if (hash === lastHash.current) return;
      const link = parseHash(hash);
      if (!link.data) {
        if (initial) {
          const start = startingSheet();
          show(start.id, start.doc);
        }
        setLoaded(true);
        return;
      }
      const decoded = await decodeText(link.data);
      if (decoded.ok) {
        const next = docFromText(decoded.text, link.transpose, link.style);
        show(isEmptyDoc(next) ? newSheetId() : keep(next), next);
        setLinkError(null);
        lastHash.current = hash;
      } else {
        setLinkError(decoded.error);
        if (initial) {
          const start = startingSheet();
          show(start.id, start.doc, true);
        }
      }
      setLoaded(true);
    },
    [show, keep],
  );

  useEffect(() => {
    void loadHash(window.location.hash, true);
    const onHash = () => void loadHash(window.location.hash, false);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [loadHash]);

  // The link and the browser's copy follow the sheet.
  const pending = useRef<SheetDoc | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const unedited = opened.current?.doc === doc ? opened.current : null;
    if (unedited?.damaged) return;
    pending.current = doc;
    const text = docText(doc);
    if (!unedited) {
      const kept = sheetUpdatedAt(idRef.current);
      if (kept !== null && kept !== baseRef.current) {
        // Never overwrite (or, when emptied, delete) what the other tab saved.
        const copy = newSheetId();
        idRef.current = copy;
        setSheetId(copy);
        setCurrentSheetId(copy);
        baseRef.current = null;
        if (text.trim() !== '') setNotice('Another tab changed this sheet, so your edits are kept as a separate copy.');
      }
      const now = Date.now();
      if (saveSheet(idRef.current, storedSheet(doc), now)) {
        baseRef.current = text.trim() === '' ? null : now;
        if (text.trim() !== '') askPersistentStorage();
      } else if (!storageWarned.current) {
        storageWarned.current = true;
        setStorageError('This browser isn’t keeping your sheets (private window, or storage full). Save a .chordsheet file to keep this one.');
      }
    }
    const timer = window.setTimeout(async () => {
      const hash = text.trim() === '' ? '' : buildHash(await encodeText(text), doc.transpose, doc.style);
      if (pending.current !== doc) return;
      pending.current = null;
      writeHash(hash);
    }, URL_UPDATE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [doc, loaded]);

  function writeHash(hash: string) {
    lastHash.current = hash;
    const url = window.location.pathname + window.location.search + hash;
    if (url !== window.location.pathname + window.location.search + window.location.hash) history.replaceState(null, '', url);
  }

  useEffect(() => {
    const flush = () => {
      const current = pending.current;
      if (!current) return;
      pending.current = null;
      const text = docText(current);
      writeHash(text.trim() === '' ? '' : buildHash(encodeTextPlain(text), current.transpose, current.style));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const parse = useMemo(() => parseSheet(doc.body), [doc.body]);

  // Issues show a moment after typing stops; fewer issues never wait, so fixing one shows at once.
  const [shownIssues, setShownIssues] = useState<SheetIssue[]>([]);
  const [marksSettled, setMarksSettled] = useState(true);
  const shownCount = useRef(0);
  useEffect(() => {
    setMarksSettled(false);
    const marks = window.setTimeout(() => setMarksSettled(true), ISSUES_DELAY_MS);
    let issues: number | undefined;
    if (parse.issues.length <= shownCount.current) {
      setShownIssues(parse.issues);
      shownCount.current = parse.issues.length;
    } else {
      issues = window.setTimeout(() => {
        setShownIssues(parse.issues);
        shownCount.current = parse.issues.length;
      }, ISSUES_DELAY_MS);
    }
    return () => {
      window.clearTimeout(marks);
      if (issues !== undefined) window.clearTimeout(issues);
    };
  }, [parse]);

  const style = useMemo(() => resolveStyle(defaults, doc.style), [defaults, doc.style]);
  const key = doc.details.key;
  const sheetWorkingKey = useMemo(() => workingKey(parse.song), [parse]);
  const display = useMemo(
    () =>
      new ChordDisplay({
        transpose: doc.transpose,
        chordsAs: style.chordsAs === 'roman' && key ? 'roman' : 'letters',
        key: key ?? (doc.transpose !== 0 ? sheetWorkingKey : null),
        majorSeventh: style.majorSeventh,
        minor: style.minor,
      }),
    [doc.transpose, style.chordsAs, style.majorSeventh, style.minor, key, sheetWorkingKey],
  );
  const shownStyle = useMemo(() => ({ ...style, chordsAs: display.options.chordsAs }), [style, display]);
  const paper: PaperSize = style.paper === 'automatic' ? likelyPaper(navigator.language) : style.paper;

  const layout = useMemo(() => {
    const header = {
      title: style.showsTitle ? doc.details.title : '',
      artist: style.showsArtist ? doc.details.artist : '',
      notes: style.showsNotes ? doc.details.notes : '',
    };
    return layoutSheet(parse.song, header, style, paper, display);
    // fontsReady: the layout measures again once the fonts are there.
  }, [parse, doc.details.title, doc.details.artist, doc.details.notes, style, paper, display, fontsReady]);

  const setBody = useCallback((body: string) => setDoc((d) => (d.body === body ? d : { ...d, body })), []);
  const setDetails = useCallback(
    (details: Partial<SheetDetails>) =>
      setDoc((d) => {
        const next = { ...d.details, ...details };
        const same = next.title === d.details.title && next.artist === d.details.artist && next.notes === d.details.notes && keysEqual(next.key, d.details.key);
        return same ? d : { ...d, details: next };
      }),
    [],
  );
  const setTranspose = useCallback((value: number) => setDoc((d) => ({ ...d, transpose: clampTranspose(value) })), []);
  const setStyle = useCallback(
    <K extends SheetSetting>(setting: K, value: SheetStyle[K]) =>
      setDoc((d) => ({ ...d, style: setOverride(d.style, defaults, setting, value, d.details.key !== null) })),
    [defaults],
  );
  const useDefault = useCallback((setting: SheetSetting) => setDoc((d) => ({ ...d, style: clearOverride(d.style, setting) })), []);
  const useDefaults = useCallback(() => setDoc((d) => ({ ...d, style: {} })), []);
  const defaultsToSave = useMemo(() => differing(doc.style, resolveStyle(defaults, {})), [doc.style, defaults]);
  const saveAsDefaults = useCallback(() => {
    const next = { ...defaults, ...doc.style };
    setDefaults(next);
    writeJSON(DEFAULTS_KEY, next);
    setDoc((d) => ({ ...d, style: {} }));
  }, [defaults, doc.style]);
  const replaceDoc = useCallback((next: SheetDoc) => setDoc(next), []);
  const newSheet = useCallback(() => {
    const id = newSheetId();
    idRef.current = id;
    setSheetId(id);
    setCurrentSheetId(id);
    baseRef.current = null;
    opened.current = null;
    setDoc({ ...EMPTY_DOC });
  }, []);
  const openSheet = useCallback(
    (id: string) => {
      const kept = loadSheet(id);
      if (!kept) return false;
      show(id, docFromStored(kept));
      return true;
    },
    [show],
  );
  const openDoc = useCallback((next: SheetDoc) => show(keep(next), next), [show, keep]);
  const deleteSheet = useCallback(
    (id: string) => {
      deleteKeptSheet(id);
      if (id === idRef.current) newSheet();
    },
    [newSheet],
  );
  const flushLink = useCallback(async () => {
    const current = pending.current;
    if (!current) return;
    const text = docText(current);
    const hash = text.trim() === '' ? '' : buildHash(await encodeText(text), current.transpose, current.style);
    if (pending.current !== current) return;
    pending.current = null;
    writeHash(hash);
  }, []);

  return {
    doc,
    parse,
    shownIssues,
    marksSettled,
    style,
    shownStyle,
    defaults,
    display,
    suggestedKey: key ? null : sheetWorkingKey,
    layout,
    paper,
    linkError,
    storageError,
    notice,
    loaded,
    sheetId,
    setBody,
    setDetails,
    setTranspose,
    setStyle,
    useDefault,
    useDefaults,
    defaultsToSave,
    saveAsDefaults,
    replaceDoc,
    newSheet,
    openSheet,
    openDoc,
    deleteSheet,
    flushLink,
    clearLinkError: () => setLinkError(null),
    clearStorageError: () => setStorageError(null),
    clearNotice: () => setNotice(null),
  };
}
