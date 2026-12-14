// The syntax guide: a search and an index on the left, the rules with examples drawn by the preview's engine.

import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useModal } from './useModal';
import { layoutSheet } from '../model/pages';
import { parseSheet } from '../model/parser';
import { DEFAULT_STYLE } from '../model/style';
import { SYNTAX_INTRODUCTION, searchSyntax, type SyntaxRule } from '../model/syntaxGuide';
import { splitSheetText } from '../model/text';
import { SheetPage } from '../render/SheetPage';

/** Text with `backticks` shown as code. */
function RuleText({ text }: { text: string }): React.ReactElement {
  const parts = text.split('`');
  return <p>{parts.map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : <React.Fragment key={i}>{part}</React.Fragment>))}</p>;
}

function Example({ source, id }: { source: string; id: string }): React.ReactElement | null {
  const layout = useMemo(() => {
    const split = splitSheetText(source);
    const header = { title: split.details.title ?? '', artist: split.details.artist ?? '', notes: split.details.notes ?? '' };
    return layoutSheet(parseSheet(split.body).song, header, { ...DEFAULT_STYLE, fitToOnePage: 'off' }, 'a4');
  }, [source]);
  const page = layout.pages[0];
  if (!page) return null;
  const margin = layout.format.margin;
  const last = page.rows[page.rows.length - 1];
  const bottom = margin + (last ? last.y + last.row.height : 0) + 0.6 * 12 * layout.scale;
  const width = layout.format.size.width;
  const crop: [number, number, number, number] = [0, Math.max(0, margin - 20), width, bottom - Math.max(0, margin - 20) + 8];
  return (
    <div className="guide-example-sheet">
      <SheetPage layout={layout} page={page} marks id={id} crop={crop} width="100%" height="auto" />
    </div>
  );
}

function RuleCard({ rule }: { rule: SyntaxRule }): React.ReactElement {
  return (
    <article className="guide-card" id={`rule-${rule.id}`}>
      <h3>{rule.title}</h3>
      <RuleText text={rule.text} />
      {rule.items && (
        <table className="guide-items">
          <tbody>
            {rule.items.map((item) => (
              <tr key={item.syntax}>
                <td>
                  <code>{item.syntax}</code>
                </td>
                <td>{item.meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rule.example && (
        <div className="guide-example">
          <pre>{rule.example}</pre>
          <Example source={rule.example} id={`ex-${rule.id}`} />
        </div>
      )}
    </article>
  );
}

export function SyntaxGuide({ onClose }: { onClose: () => void }): React.ReactElement {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const rules = searchSyntax(query);
  const search = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useModal(card, search, onClose);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={card} className="modal-card guide" role="dialog" aria-modal="true" aria-label="Sheet syntax guide" onClick={(e) => e.stopPropagation()}>
        <div className="guide-sidebar">
          <div className="guide-sidebar-top">
            <div className="guide-search">
              <Search size={13} />
              <input ref={search} aria-label="Search syntax" placeholder="Search syntax…" value={query} onChange={(e) => setQuery(e.target.value)} />
              {query && (
                <button className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}>
                  <X size={12} />
                </button>
              )}
            </div>
            <button className="btn btn-icon guide-mobile-close" aria-label="Close syntax guide" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          <nav>
            {rules.map((rule) => (
              <button
                key={rule.id}
                className={`guide-nav ${selected === rule.id ? 'selected' : ''}`}
                onClick={() => {
                  setSelected(rule.id);
                  document.getElementById(`rule-${rule.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {rule.title}
              </button>
            ))}
          </nav>
        </div>
        <div className="guide-content">
          <div className="guide-header">
            <h2>Sheet Syntax</h2>
            <button className="btn btn-icon" aria-label="Close" onClick={onClose}>
              <X size={14} />
            </button>
          </div>
          <p className="guide-intro">{SYNTAX_INTRODUCTION}</p>
          {rules.length === 0 && <p className="guide-intro">No rules match “{query}”.</p>}
          {rules.map((rule) => (
            <RuleCard key={rule.id} rule={rule} />
          ))}
        </div>
      </div>
    </div>
  );
}
