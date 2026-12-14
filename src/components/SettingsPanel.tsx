// The sheet's layout and display controls, as in Holst's Sheet Settings panel. A value the sheet sets
// itself shows a reset button (Use Default); Use Defaults drops them all, and Save as Defaults makes them
// the defaults for every sheet in this browser.

import React, { useRef } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { keyName, transposeKey } from '../model/music';
import { SETTING_OPTIONS, TRANSPOSE_RANGE, type SheetSetting, type SheetStyle } from '../model/style';
import type { SheetState } from '../state/useSheet';
import { useModal } from './useModal';

interface SettingsPanelProps {
  sheet: SheetState;
  onSaveDefaults: () => void;
  asSheet?: boolean;
  onClose?: () => void;
}

function SettingsSheetFrame({ onClose, children }: { onClose: () => void; children: React.ReactNode }): React.ReactElement {
  const sheetRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModal(sheetRef, closeRef, onClose);
  return (
    <div className="settings-backdrop" onClick={onClose}>
      <aside
        ref={sheetRef}
        className="settings-panel settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Sheet settings"
        data-qa="settings-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-sheet-header">
          <h3>Sheet Settings</h3>
          <button ref={closeRef} className="btn btn-icon" aria-label="Close settings" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </aside>
    </div>
  );
}

export function SettingsPanel({ sheet, onSaveDefaults, asSheet = false, onClose }: SettingsPanelProps): React.ReactElement {
  const style = sheet.shownStyle;
  const own = sheet.doc.style;
  const hasKey = sheet.doc.details.key !== null;
  const nothingChanged = Object.keys(own).length === 0;

  const label = (title: string, setting: SheetSetting) => (
    <span className="setting-label">
      {title}
      {own[setting] !== undefined && (
        <button className="reset-button" title="Changed for this sheet. Use Default" aria-label={`Use Default for ${title}`} onClick={() => sheet.useDefault(setting)}>
          <RotateCcw size={10} />
        </button>
      )}
    </span>
  );

  const picker = <K extends SheetSetting>(title: string, setting: K, disabled: (value: SheetStyle[K]) => boolean = () => false) => (
    <div className="form-row setting-row">
      {label(title, setting)}
      <select
        className="select-input"
        aria-label={title}
        data-qa={`setting-${setting}`}
        value={String(style[setting])}
        onChange={(e) => {
          const option = SETTING_OPTIONS[setting].find((o) => String(o.value) === e.target.value);
          if (option) sheet.setStyle(setting, option.value as SheetStyle[K]);
        }}
      >
        {SETTING_OPTIONS[setting].map((o) => (
          <option key={String(o.value)} value={String(o.value)} disabled={disabled(o.value as SheetStyle[K])}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  const toggle = (title: string, setting: 'showsTitle' | 'showsArtist' | 'showsNotes' | 'pageNumbers') => (
    <label className="form-row setting-row toggle-row">
      {label(title, setting)}
      <input type="checkbox" checked={style[setting]} onChange={(e) => sheet.setStyle(setting, e.target.checked)} />
    </label>
  );

  const transpose = sheet.doc.transpose;
  const shift = transpose > 0 ? `+${transpose}` : String(transpose);
  const key = sheet.doc.details.key;

  const content = (
    <>
      <div className="settings-scroll">
        <section>
          <h4>Page</h4>
          {picker('Paper', 'paper')}
          {picker('Orientation', 'orientation')}
          {picker('Margins', 'layout')}
          {picker('Font Size', 'fontSize')}
          {picker('Row Gap', 'rowGap')}
          {picker('Fit to 1 Page', 'fitToOnePage')}
          {toggle('Page Numbers', 'pageNumbers')}
        </section>
        <section>
          <h4>Header</h4>
          {toggle('Show Title', 'showsTitle')}
          {toggle('Show Artist', 'showsArtist')}
          {toggle('Show Notes', 'showsNotes')}
        </section>
        <section>
          <h4>Transpose</h4>
          <div className="form-row setting-row" title="Transposes the sheet only; the text keeps the chords as typed">
            <span className="setting-label">Semitones</span>
            <div className="stepper">
              <button
                className="btn btn-icon"
                aria-label="Transpose down"
                title="Transpose down a semitone (⌥⌘↓)"
                disabled={transpose <= TRANSPOSE_RANGE.min}
                onClick={() => sheet.setTranspose(transpose - 1)}
              >
                <Minus size={12} />
              </button>
              <span className="stepper-value" data-qa="transpose">
                {transpose === 0 ? '0' : shift}
              </span>
              <button
                className="btn btn-icon"
                aria-label="Transpose up"
                title="Transpose up a semitone (⌥⌘↑)"
                disabled={transpose >= TRANSPOSE_RANGE.max}
                onClick={() => sheet.setTranspose(transpose + 1)}
              >
                <Plus size={12} />
              </button>
              {transpose !== 0 && (
                <button className="link-button" onClick={() => sheet.setTranspose(0)}>
                  Reset
                </button>
              )}
            </div>
          </div>
          {transpose !== 0 && key && <p className="settings-footer">Prints in {keyName(transposeKey(key, transpose))}.</p>}
        </section>
        <section>
          <h4>Chords</h4>
          {picker('Major 7th', 'majorSeventh')}
          {picker('Minor', 'minor')}
          {picker('Chords As', 'chordsAs', (v) => v === 'roman' && !hasKey)}
          {!hasKey && <p className="settings-footer">Set the key to use Roman numerals.</p>}
        </section>
      </div>
      <div className="settings-actions">
        <button className="btn" disabled={nothingChanged} title="Drop everything this sheet changes, so it follows the defaults" onClick={sheet.useDefaults}>
          Use Defaults
        </button>
        <button className="btn" disabled={nothingChanged} title="Make this sheet's changes the defaults for every sheet in this browser" onClick={onSaveDefaults}>
          Save as Defaults
        </button>
      </div>
    </>
  );

  if (asSheet && onClose) {
    return <SettingsSheetFrame onClose={onClose}>{content}</SettingsSheetFrame>;
  }

  return (
    <aside className="settings-panel" aria-label="Sheet settings">
      {content}
    </aside>
  );
}
