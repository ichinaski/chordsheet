import { flushSync } from 'react-dom';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FilePlus, FileText, FolderOpen, Heart, HelpCircle, Image, Library, Link, Share, SlidersHorizontal } from 'lucide-react';
import { BrandIcon } from './components/BrandIcon';
import { DONATE_URL, GITHUB_URL, GitHubIcon } from './components/ProjectLinks';
import { EditorPane } from './components/EditorPane';
import { PreviewPane } from './components/PreviewPane';
import { SettingsPanel } from './components/SettingsPanel';
import { SyntaxGuide } from './components/SyntaxGuide';
import { ConfirmDialog, type ConfirmRequest } from './components/ConfirmDialog';
import { Menu, MenuItem, MenuLink, MenuSection, MenuSeparator } from './components/Menu';
import { SheetsDialog } from './components/SheetsDialog';
import { sheetLabel, whenEdited } from './components/sheetLabels';
import { useCompact } from './components/useCompact';
import { EXAMPLE_SHEET } from './model/example';
import { SETTING_NAMES, valueName, type SheetSetting, type SheetStyle } from './model/style';
import { MAX_SHEET_FILE_BYTES, SHEET_FILE_EXTENSION, readSheetFile, writeSheetFile } from './model/sheetFile';
import { fileName } from './model/text';
import { copyText, downloadBlob } from './render/files';
import { loadFonts } from './render/fonts';
import { SheetPage } from './render/SheetPage';
import { listSheets, type SheetSummary } from './state/library';
import { docFromText, isEmptyDoc, storedSheet, useSheet } from './state/useSheet';

const SPLIT_KEY = 'chordsheet.split';
const SETTINGS_KEY = 'chordsheet.showSettings';
/** Recent sheets shown in the sheet menu; the rest are under All Sheets. */
const RECENT_IN_MENU = 8;
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

function readNumber(key: string, fallback: number): number {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

export default function App(): React.ReactElement {
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    void loadFonts().then(() => setFontsReady(true));
  }, []);
  const sheet = useSheet(fontsReady);
  const fileInput = useRef<HTMLInputElement>(null);
  const compact = useCompact();
  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>('edit');
  const pickedInitialTab = useRef(false);
  useEffect(() => {
    if (!sheet.loaded || pickedInitialTab.current) return;
    pickedInitialTab.current = true;
    if (sheet.doc.body.trim() !== '') setActiveTab('preview');
  }, [sheet.loaded, sheet.doc.body]);
  const [guide, setGuide] = useState(false);
  const [showSettings, setShowSettings] = useState(() => {
    try {
      return localStorage.getItem(SETTINGS_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileSettings, setMobileSettings] = useState(false);
  useEffect(() => {
    if (!compact) setMobileSettings(false);
  }, [compact]);
  const settingsOpen = compact ? mobileSettings : showSettings;
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [split, setSplit] = useState(() => Math.min(0.7, Math.max(0.2, readNumber(SPLIT_KEY, 1 / 3))));
  const [printing, setPrinting] = useState(false);
  const [menu, setMenu] = useState<{ kind: 'sheet' | 'export'; anchor: DOMRect } | null>(null);
  const [allSheets, setAllSheets] = useState<SheetSummary[] | null>(null);
  const [recent, setRecent] = useState<SheetSummary[]>([]);

  const say = useCallback((text: string, error = false) => setStatus({ text, error }), []);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), status.error ? 6000 : 2500);
    return () => window.clearTimeout(timer);
  }, [status]);
  useEffect(() => {
    if (sheet.linkError) {
      say(sheet.linkError, true);
      sheet.clearLinkError();
    }
    if (sheet.storageError) {
      say(sheet.storageError, true);
      sheet.clearStorageError();
    }
    if (sheet.notice) {
      say(sheet.notice);
      sheet.clearNotice();
    }
  }, [sheet, say]);

  const empty = sheet.doc.body.trim() === '';
  const title = sheet.doc.details.title;
  const isBlank = isEmptyDoc(sheet.doc);
  const otherRecent = recent.filter((s) => s.id !== sheet.sheetId);
  const errors = sheet.parse.issues.filter((i) => i.severity === 'error').length;

  /** Asks first when the sheet has errors: they print as typed. */
  const checkErrors = useCallback(
    (action: string, run: () => void) => {
      if (errors === 0) return run();
      setConfirm({
        title: errors === 1 ? 'The sheet has an error' : `The sheet has ${errors} errors`,
        message: `Chords that couldn’t be read print as typed. ${action} anyway?`,
        confirm: action,
        onConfirm: run,
      });
    },
    [errors],
  );

  const onNew = () => {
    sheet.newSheet();
    if (compact) setActiveTab('edit');
    say('New sheet');
  };
  const onOpen = () => fileInput.current?.click();
  const openFile = async (file: File) => {
    if (file.size > MAX_SHEET_FILE_BYTES) return say('That file is too large for a sheet.', true);
    const read = readSheetFile(await file.text());
    if (!read.ok) return say(read.error, true);
    if (read.text.trim() === '') return say('That file has no sheet in it.', true);
    const doc = docFromText(read.text, read.transpose, read.style);
    if (read.kind === 'text' && doc.details.title === '') doc.details.title = file.name.replace(/\.[^.]*$/, '');
    sheet.openDoc(doc);
    say(`Opened ${file.name}`);
  };
  const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void openFile(file);
  };
  const onSaveFile = () => {
    if (isBlank) return;
    const content = writeSheetFile(storedSheet(sheet.doc));
    downloadBlob(new Blob([content], { type: 'application/json' }), fileName(title, SHEET_FILE_EXTENSION));
    say('Sheet file downloaded');
  };
  const openKept = (id: string) => {
    if (!sheet.openSheet(id)) say('That sheet is no longer in this browser.', true);
  };
  const openMenu = (kind: 'sheet' | 'export', event: React.MouseEvent<HTMLElement>) => {
    if (menu?.kind === kind) return setMenu(null);
    if (kind === 'sheet') setRecent(listSheets());
    setMenu({ kind, anchor: event.currentTarget.getBoundingClientRect() });
  };
  const choose = (action: () => void) => () => {
    setMenu(null);
    action();
  };

  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  // A dropped file waits for open dialogs to close, so nothing changes underneath them.
  const dialogOpenRef = useRef(false);
  dialogOpenRef.current = Boolean(confirm || allSheets || guide || (compact && mobileSettings));
  // A .chordsheet or text file dropped anywhere on the page opens it; text dropped into the editor is left alone.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (dialogOpenRef.current) return;
      const file = e.dataTransfer?.files[0];
      if (file) void openFileRef.current(file);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
  const onCopyLink = async () => {
    // The link is written a moment after typing; make sure the copy has the latest text.
    await sheet.flushLink();
    const ok = await copyText(window.location.href);
    say(ok ? 'Link copied' : 'Couldn’t copy the link', !ok);
  };
  const onPrint = () => checkErrors('Export', () => window.print());
  const onPng = () =>
    checkErrors('Export', async () => {
      try {
        // The image export (and React's server renderer) load only when first used.
        const { exportPngs } = await import('./render/export');
        const count = await exportPngs(sheet.layout, title);
        say(count === 1 ? 'Page image downloaded' : `${count} page images downloaded`);
      } catch (error) {
        say(error instanceof Error ? error.message : 'The page images could not be saved.', true);
      }
    });

  // Printing, from the toolbar or the browser's own menu: the pages go in the print area, the page size is set,
  // and the title names the PDF ("Title – Artist").
  const printInfo = useRef({ size: sheet.layout.format.size, name: '' });
  printInfo.current = {
    size: sheet.layout.format.size,
    name: [title.trim(), sheet.doc.details.artist.trim()].filter(Boolean).join(' – ') || 'Sheet',
  };
  useEffect(() => {
    let previous: string | null = null;
    let style: HTMLStyleElement | null = null;
    let frame = 0;
    const ends = ['focus', 'pointerdown', 'keydown'] as const;
    const after = () => {
      if (previous === null) return;
      cancelAnimationFrame(frame);
      ends.forEach((e) => window.removeEventListener(e, after));
      style?.remove();
      document.title = previous;
      previous = null;
      setPrinting(false);
    };
    const before = () => {
      if (previous !== null) return;
      const { size, name } = printInfo.current;
      style = document.createElement('style');
      style.textContent = `@page { size: ${size.width}pt ${size.height}pt; margin: 0; }`;
      document.head.appendChild(style);
      previous = document.title;
      document.title = name;
      // The pages must be in the document before the browser lays out the print.
      flushSync(() => setPrinting(true));
      // `afterprint` ends it; where it never comes, so does the next interaction after the dialog.
      frame = requestAnimationFrame(() => ends.forEach((e) => window.addEventListener(e, after, { once: true })));
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      after();
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  // Keyboard: ⌘P exports a PDF, ⌘S saves the .chordsheet file, ⌘O opens one, ⌥⌘↑/↓ transpose, ⌘/ opens the guide.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      // Dialogs keep the keyboard: no sheet changes underneath them (⌘/ still closes the guide).
      if (confirm || allSheets || (compact && mobileSettings) || (guide && key !== '/')) {
        if (key === 's' || key === 'o' || key === 'p') e.preventDefault();
        return;
      }
      setMenu(null);
      if (key === 'p' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (!empty && fontsReady) onPrint();
      } else if (key === 's' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        onSaveFile();
      } else if (key === 'o' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        onOpen();
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        sheet.setTranspose(sheet.doc.transpose + (e.key === 'ArrowUp' ? 1 : -1));
      } else if (e.key === '/') {
        e.preventDefault();
        setGuide((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onSaveDefaults = () => {
    const changes = Object.entries(sheet.defaultsToSave) as [SheetSetting, SheetStyle[SheetSetting]][];
    const summary = changes.map(([s, v]) => `${SETTING_NAMES[s]}: ${valueName(s, v)}`).join(', ');
    setConfirm({
      title: 'Save as Defaults?',
      message:
        changes.length > 0
          ? `New sheets, and sheets that don’t set their own, will use ${summary}. This sheet then follows the defaults.`
          : 'This sheet’s values already match the defaults. It will follow them from now on.',
      confirm: 'Save as Defaults',
      onConfirm: () => {
        sheet.saveAsDefaults();
        say('Saved as defaults');
      },
    });
  };

  const toggleSettings = () => {
    if (compact) {
      setMobileSettings((v) => !v);
      return;
    }
    setShowSettings((v) => {
      try {
        localStorage.setItem(SETTINGS_KEY, String(!v));
      } catch {
        // Not kept.
      }
      return !v;
    });
  };

  // The divider between the editor and the preview: dragged, or moved with the arrow keys.
  const body = useRef<HTMLDivElement>(null);
  const keepSplit = (value: number) => {
    try {
      localStorage.setItem(SPLIT_KEY, String(value));
    } catch {
      // Not kept.
    }
    return value;
  };
  const onDividerKey = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowLeft' ? -0.02 : event.key === 'ArrowRight' ? 0.02 : 0;
    if (step === 0) return;
    event.preventDefault();
    setSplit((s) => keepSplit(Math.min(0.7, Math.max(0.2, s + step))));
  };
  const onDividerDown = (event: React.PointerEvent) => {
    event.preventDefault();
    const el = body.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const settingsWidth = showSettings ? 280 : 0;
    const move = (e: PointerEvent) => {
      const next = Math.min(0.7, Math.max(0.2, (e.clientX - rect.left) / Math.max(1, rect.width - settingsWidth)));
      setSplit(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSplit((s) => keepSplit(s));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="app">
      <div className="toolbar">
        <div className="toolbar-group">
          <button
            className={`sheet-menu-btn ${menu?.kind === 'sheet' ? 'open' : ''}`}
            onClick={(e) => openMenu('sheet', e)}
            title="Sheets: new, open, save and recent"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'sheet'}
            data-qa="sheet-menu"
          >
            <BrandIcon size={16} />
            <span className="sheet-menu-title">{title.trim() || 'Untitled Sheet'}</span>
            <ChevronDown size={13} className="menu-chevron" />
          </button>
          <input ref={fileInput} type="file" accept=".chordsheet,.txt,.text,.md,application/json,text/plain" hidden onChange={onFile} />
        </div>
        <div className="toolbar-group toolbar-center" />
        <div className="toolbar-group toolbar-right">
          <button className="btn btn-copy-link" onClick={onCopyLink} disabled={isBlank} title="Copy a link that opens this sheet" aria-label="Copy Link">
            <Link size={14} /> <span className="btn-label">Copy Link</span>
          </button>
          <button
            className={`btn btn-primary btn-export ${menu?.kind === 'export' ? 'open' : ''}`}
            onClick={(e) => openMenu('export', e)}
            disabled={empty || !fontsReady}
            title="Export the sheet as PDF or images"
            aria-label="Export"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'export'}
          >
            <Share size={13} /> <span className="btn-label">Export</span>
            <ChevronDown size={12} />
          </button>
          <span className="toolbar-divider" />
          <button className="btn btn-icon" onClick={() => setGuide(true)} title={`Syntax guide (${MOD}/)`} aria-label="Syntax guide">
            <HelpCircle size={15} />
          </button>
          <button
            className={`btn btn-icon ${settingsOpen ? 'btn-active' : ''}`}
            onClick={toggleSettings}
            title={settingsOpen ? 'Hide settings' : 'Show settings'}
            aria-label="Sheet settings"
            aria-pressed={settingsOpen}
          >
            <SlidersHorizontal size={15} />
          </button>
          {!compact && (
            <>
              <span className="toolbar-divider" />
              <a
                className="toolbar-icon-link"
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Open source on GitHub"
                aria-label="Open source on GitHub"
              >
                <GitHubIcon size={15} />
              </a>
              <a
                className="toolbar-icon-link toolbar-icon-donate"
                href={DONATE_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Donate"
                aria-label="Donate"
              >
                <Heart size={15} />
              </a>
            </>
          )}
        </div>
      </div>

      {compact && (
        <div className="view-tabs" role="tablist" aria-label="View" data-qa="view-tabs">
          <button
            role="tab"
            aria-selected={activeTab === 'edit'}
            className={`view-tab ${activeTab === 'edit' ? 'active' : ''}`}
            onClick={() => setActiveTab('edit')}
            data-qa="tab-edit"
          >
            Edit
            {errors > 0 && (
              <span className="view-tab-badge" aria-label={errors === 1 ? '1 error' : `${errors} errors`}>
                {errors}
              </span>
            )}
          </button>
          <button
            role="tab"
            aria-selected={activeTab === 'preview'}
            className={`view-tab ${activeTab === 'preview' ? 'active' : ''}`}
            onClick={() => setActiveTab('preview')}
            data-qa="tab-preview"
          >
            Preview
          </button>
        </div>
      )}

      {menu?.kind === 'sheet' && (
        <Menu anchor={menu.anchor} align="left" width={290} label="Sheet" onClose={() => setMenu(null)}>
          <MenuItem icon={<FilePlus size={14} />} label="New Sheet" onSelect={choose(onNew)} />
          <MenuItem icon={<FolderOpen size={14} />} label="Open .chordsheet…" shortcut={`${MOD}O`} onSelect={choose(onOpen)} />
          <MenuItem icon={<Download size={14} />} label="Save .chordsheet" shortcut={`${MOD}S`} disabled={isBlank} onSelect={choose(onSaveFile)} />
          {otherRecent.length > 0 && (
            <>
              <MenuSeparator />
              <MenuSection>Recent</MenuSection>
              {otherRecent.slice(0, RECENT_IN_MENU).map((s) => (
                <MenuItem
                  key={s.id}
                  label={sheetLabel(s)}
                  detail={[s.artist, whenEdited(s.updatedAt)].filter(Boolean).join(' · ')}
                  onSelect={choose(() => openKept(s.id))}
                  qa="recent-sheet"
                />
              ))}
            </>
          )}
          {recent.length > 0 && (
            <>
              <MenuSeparator />
              <MenuItem icon={<Library size={14} />} label="All Sheets…" onSelect={choose(() => setAllSheets(listSheets()))} />
            </>
          )}
          <MenuSeparator />
          <MenuLink icon={<GitHubIcon size={14} />} label="GitHub" href={GITHUB_URL} onSelect={() => setMenu(null)} />
          <MenuLink icon={<Heart size={14} />} label="Donate" href={DONATE_URL} onSelect={() => setMenu(null)} />
          <div className="menu-note">Sheets are saved in this browser as you type.</div>
        </Menu>
      )}
      {menu?.kind === 'export' && (
        <Menu anchor={menu.anchor} align="right" width={300} label="Export" onClose={() => setMenu(null)}>
          <MenuItem
            icon={<FileText size={15} />}
            label="PDF…"
            detail="Choose Save as PDF in the print dialog"
            shortcut={`${MOD}P`}
            onSelect={choose(onPrint)}
          />
          <MenuItem icon={<Image size={15} />} label="PNG Images" detail="One image per page" onSelect={choose(onPng)} />
        </Menu>
      )}

      <div className="workspace" ref={body}>
        <div
          className={`editor-column ${compact && activeTab !== 'edit' ? 'pane-hidden' : ''}`}
          style={compact ? undefined : { flexBasis: `${split * 100}%` }}
        >
          <EditorPane sheet={sheet} compact={compact} onLoadExample={() => sheet.replaceDoc(docFromText(EXAMPLE_SHEET))} />
        </div>
        <div
          className="divider"
          onPointerDown={onDividerDown}
          onKeyDown={onDividerKey}
          tabIndex={0}
          role="separator"
          aria-label="Resize the editor"
          aria-orientation="vertical"
          aria-valuemin={20}
          aria-valuemax={70}
          aria-valuenow={Math.round(split * 100)}
        />
        <div className={`preview-column ${compact && activeTab !== 'preview' ? 'pane-hidden' : ''}`}>
          <PreviewPane sheet={sheet} empty={empty} />
        </div>
        {settingsOpen && <SettingsPanel sheet={sheet} onSaveDefaults={onSaveDefaults} asSheet={compact} onClose={compact ? () => setMobileSettings(false) : undefined} />}
      </div>

      {status && (
        <div className={`toast ${status.error ? 'toast-error' : ''}`} role="status">
          {status.text}
        </div>
      )}
      {guide && <SyntaxGuide onClose={() => setGuide(false)} />}
      {allSheets && (
        <SheetsDialog
          sheets={allSheets}
          currentId={sheet.sheetId}
          onOpen={(id) => {
            setAllSheets(null);
            openKept(id);
          }}
          onDelete={(id) => {
            sheet.deleteSheet(id);
            setAllSheets(listSheets());
          }}
          onClose={() => setAllSheets(null)}
        />
      )}
      {confirm && (
<ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      )}
      {printing && (
        <div className="print-root" aria-hidden>
          {sheet.layout.pages.map((page) => (
            <SheetPage key={page.index} layout={sheet.layout} page={page} marks={false} id={`print${page.index}`} className="print-page" />
          ))}
        </div>
      )}
    </div>
  );
}
