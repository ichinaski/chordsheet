// The editor: Title, Artist, Notes and Key fields, the plain-text body and the issues list. Header lines at
// the top of the text (Title, Artist, Notes, Key) move into the fields once an edit finishes them (Return
// after the line, or a multi-line paste), and when the editor loses focus. The move goes through the
// browser's own editing, so Undo puts the lines back; lines put back that way stay until one is edited.

import React, { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, Info } from 'lucide-react';
import { textOffset } from '../model/layout';
import { keyName } from '../model/music';
import { formatIssue, type SheetIssue } from '../model/sheet';
import { finishedLines, takeHeader, textLines, readAnyHeaderLine, type SheetDetails } from '../model/text';
import type { SheetState } from '../state/useSheet';
import { KeyMenu } from './KeyMenu';

export const EDITOR_PLACEHOLDER = '[Verse]\n| C | Am | F | G |\n| Dm7 G7 | C ||';
const COLLAPSED_ISSUES = 5;

export interface EditorHandle {
  select(line: number, column: number, length: number): void;
}

interface EditorPaneProps {
  sheet: SheetState;
  onLoadExample: () => void;
  compact?: boolean;
}

/** The non-blank header lines at the top of a text. */
function headerLinesAtTop(text: string): string[] {
  const lines: string[] = [];
  for (const line of textLines(text)) {
    if (line.trim() === '') continue;
    const header = readAnyHeaderLine(line);
    if (!header || header.type === 'unreadable') break;
    lines.push(line);
  }
  return lines;
}

function startsWithLines(text: string, held: string[]): boolean {
  const top = textLines(text).filter((l) => l.trim() !== '').slice(0, held.length);
  return top.length === held.length && top.every((l, i) => l === held[i]);
}

export const EditorPane = forwardRef<EditorHandle, EditorPaneProps>(function EditorPane({ sheet, onLoadExample, compact = false }, ref) {
  const { doc } = sheet;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const held = useRef<string[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const select = useCallback((line: number, column: number, length: number) => {
      const el = textarea.current;
      if (!el) return;
      const start = textOffset(el.value, line, column);
      const end = textOffset(el.value, line, column + Math.max(1, length));
      el.focus();
      el.setSelectionRange(start, end);
      // Scroll the selection into view: roughly its line's place in the editor.
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 18;
      const top = (line - 1) * lineHeight;
      if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 2 * lineHeight) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
  }, []);
  useImperativeHandle(ref, () => ({ select }), [select]);

  // The latest text and details, for the deferred take below.
  const latest = useRef(doc);
  latest.current = doc;
  // Takes the browser can undo: the text right after each one and the fields before it, so Undo puts both
  // back (and Redo takes them again).
  const undoTakes = useRef<{ body: string; before: Partial<SheetDetails>; after: Partial<SheetDetails> }[]>([]);
  const redoTakes = useRef<typeof undoTakes.current>([]);
  const applying = useRef(false);

  // Replaces the text through the browser's editing, so it is one Undo step. It runs after the event that
  // found it: Chrome ignores editing commands while it is still dispatching the user's own input.
  const applyTake = useCallback(
    (body: string, details: Partial<SheetDetails>, caret: number | null) => {
      const el = textarea.current;
      if (!el) return;
      const current = latest.current.details;
      const before = Object.fromEntries(Object.keys(details).map((key) => [key, current[key as keyof SheetDetails]])) as Partial<SheetDetails>;
      sheet.setDetails(details);
      const next = caret === null ? document.activeElement : null;
      applying.current = true;
      el.focus();
      el.select();
      if (body === '') document.execCommand('delete');
      else document.execCommand('insertText', false, body);
      applying.current = false;
      if (el.value !== body) sheet.setBody(body);
      else {
        undoTakes.current.push({ body, before, after: details });
        redoTakes.current = [];
      }
      if (caret !== null) {
        const at = Math.max(0, Math.min(caret, body.length));
        el.setSelectionRange(at, at);
      } else if (next instanceof HTMLElement && next !== el && next !== document.body) {
        next.focus();
      }
    },
    [sheet],
  );

  const onChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = event.target.value;
      if (applying.current) {
        sheet.setBody(value);
        return;
      }
      const inputType = (event.nativeEvent as InputEvent).inputType ?? '';
      if (inputType === 'historyUndo' || inputType === 'historyRedo') {
        if (inputType === 'historyUndo') {
          const last = undoTakes.current[undoTakes.current.length - 1];
          if (last && last.body === doc.body) {
            undoTakes.current.pop();
            redoTakes.current.push(last);
            sheet.setDetails(last.before);
          }
        } else {
          const last = redoTakes.current[redoTakes.current.length - 1];
          if (last && last.body === value) {
            redoTakes.current.pop();
            undoTakes.current.push(last);
            sheet.setDetails(last.after);
          }
        }
        // Lines an undo put back are not taken again until one of them is edited.
        const lines = headerLinesAtTop(value);
        held.current = lines.length > 0 ? lines : null;
        sheet.setBody(value);
        return;
      }
      if (held.current && !startsWithLines(value, held.current)) held.current = null;
      const lines = held.current ? 0 : finishedLines(doc.body, value);
      const taken = lines > 0 ? takeHeader(value, lines) : null;
      sheet.setBody(value);
      if (taken) {
        const removed = value.length - taken.body.length;
        const caret = (event.target.selectionStart ?? value.length) - Math.max(removed, 0);
        setTimeout(() => {
          // Skipped if the text changed again in the meantime; the next edit finds it.
          if (textarea.current?.value === value) applyTake(taken.body, taken.details, caret);
        }, 0);
      }
    },
    [doc.body, sheet, applyTake],
  );

  // Leaving the editor finishes every header line at the top, the last one too.
  const onBlur = useCallback(() => {
    if (applying.current) return;
    setTimeout(() => {
      const body = latest.current.body;
      if (held.current && startsWithLines(body, held.current)) return;
      const taken = takeHeader(body, Number.MAX_SAFE_INTEGER);
      if (taken) applyTake(taken.body, taken.details, null);
    }, 0);
  }, [applyTake]);

  const issues = sheet.shownIssues;
  const errors = issues.filter((i) => i.severity === 'error').length;
  const notes = issues.length - errors;
  const listed = showAll ? issues : issues.slice(0, COLLAPSED_ISSUES);
  const empty = doc.body.trim() === '';
  const showFields = !compact || detailsOpen;
  const detailsSummary = [
    doc.details.title.trim(),
    doc.details.artist.trim(),
    doc.details.key ? keyName(doc.details.key) : '',
    doc.details.notes.trim(),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="editor-pane">
      {compact && (
        <button
          type="button"
          className={`details-toggle ${detailsOpen ? 'open' : ''}`}
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
          data-qa="details-toggle"
        >
          {detailsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="details-toggle-label">Details</span>
          {!detailsOpen && <span className="details-toggle-summary">{detailsSummary || 'Title, artist, key, notes'}</span>}
        </button>
      )}
      {showFields && (
        <div className="editor-fields">
          <label className="field-label" htmlFor="field-title">
            Title
          </label>
          <input
            id="field-title"
            className="text-input field-input field-title"
            placeholder="Untitled"
            value={doc.details.title}
            onChange={(e) => sheet.setDetails({ title: e.target.value })}
          />
          <label className="field-label" htmlFor="field-artist">
            Artist
          </label>
          <input
            id="field-artist"
            className="text-input field-input"
            placeholder="Optional"
            value={doc.details.artist}
            onChange={(e) => sheet.setDetails({ artist: e.target.value })}
          />
          <label className="field-label" htmlFor="field-key">
            Key
          </label>
          <KeyMenu
            id="field-key"
            className="field-input"
            value={doc.details.key}
            suggested={sheet.suggestedKey}
            onChange={(key) => sheet.setDetails({ key })}
          />
          <label className="field-label" htmlFor="field-notes">
            Notes
          </label>
          <input
            id="field-notes"
            className="text-input field-input"
            placeholder="Tempo, feel, capo"
            value={doc.details.notes}
            onChange={(e) => sheet.setDetails({ notes: e.target.value })}
          />
        </div>
      )}
      {empty && (
        <div className="empty-hint">
          <span>Type the chords as text, or</span>
          <button className="btn btn-small" onClick={onLoadExample}>
            Load Example
          </button>
        </div>
      )}
      <textarea
        ref={textarea}
        className="editor-text"
        data-qa="editor"
        aria-label="Sheet text"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        placeholder={EDITOR_PLACEHOLDER}
        value={doc.body}
        onChange={onChange}
        onBlur={onBlur}
      />
      {issues.length > 0 && (
        <div className="issues" data-qa="issues">
          <div className="issues-summary">
            {[errors > 0 ? (errors === 1 ? '1 error' : `${errors} errors`) : null, notes > 0 ? (notes === 1 ? '1 note' : `${notes} notes`) : null]
              .filter(Boolean)
              .join(', ') + (errors > 0 ? ' · errors print as typed' : '')}
          </div>
          <ul className="issues-list">
            {listed.map((issue: SheetIssue, i) => (
              <li key={i}>
                <button
                  className={`issue issue-${issue.severity}`}
                  title="Select it in the editor"
                  onClick={() => select(issue.line, issue.column, Array.from(issue.token).length)}
                >
                  {issue.severity === 'error' ? <AlertCircle size={13} /> : <Info size={13} />}
                  <span>{formatIssue(issue)}</span>
                </button>
              </li>
            ))}
          </ul>
          {issues.length > COLLAPSED_ISSUES && (
            <button className="link-button" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show fewer' : `Show all ${issues.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
});

