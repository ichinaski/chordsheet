// Every sheet kept in this browser: search, open and delete.

import React, { useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { SheetSummary } from '../state/library';
import { useModal } from './useModal';
import { sheetLabel, whenEdited } from './sheetLabels';

interface SheetsDialogProps {
  sheets: SheetSummary[];
  currentId: string;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function SheetsDialog({ sheets, currentId, onOpen, onDelete, onClose }: SheetsDialogProps): React.ReactElement {
  const card = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useModal(card, search, onClose);
  const [query, setQuery] = useState('');
  // Deleting asks in the row first: a second click on Delete removes the sheet.
  const [confirming, setConfirming] = useState<string | null>(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q === '' ? sheets : sheets.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q));
  }, [sheets, query]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={card} className="modal-card sheets" role="dialog" aria-modal="true" aria-label="All Sheets" onClick={(e) => e.stopPropagation()}>
        <h3>All Sheets</h3>
        <input
          ref={search}
          className="text-input"
          placeholder="Search by title or artist"
          aria-label="Search sheets"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="sheets-list" data-qa="sheets-list">
          {shown.length === 0 && <div className="sheets-empty">{sheets.length === 0 ? 'No sheets yet.' : 'No sheets match.'}</div>}
          {shown.map((s) => (
            <div key={s.id} className={`sheets-row ${s.id === currentId ? 'current' : ''}`}>
              <button className="sheets-open" onClick={() => onOpen(s.id)} title="Open this sheet">
                <span className="sheets-title-row">
                  <span className="sheets-title">{sheetLabel(s)}</span>
                  {s.id === currentId && <span className="sheets-badge">Open</span>}
                </span>
                <span className="sheets-meta">{[s.artist, whenEdited(s.updatedAt)].filter(Boolean).join(' · ')}</span>
              </button>
              {confirming === s.id ? (
                <span className="sheets-confirm">
                  <button className="btn btn-small" onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    className="btn btn-small btn-danger"
                    onClick={() => {
                      setConfirming(null);
                      onDelete(s.id);
                    }}
                  >
                    Delete
                  </button>
                </span>
              ) : (
                <button
                  className="icon-button sheets-delete"
                  onClick={() => setConfirming(s.id)}
                  title="Delete from this browser"
                  aria-label={`Delete ${sheetLabel(s)}`}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
        <p className="sheets-note">Sheets are kept in this browser, which may clear them after a while unused. Save a .chordsheet file to keep a copy.</p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
