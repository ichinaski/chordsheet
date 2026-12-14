// The preview: the printed pages, scaled to fit the pane. It is never editable.

import React, { useEffect, useRef, useState } from 'react';
import { keyName, transposeKey } from '../model/music';
import { SheetPage } from '../render/SheetPage';
import type { SheetState } from '../state/useSheet';

export function PreviewPane({ sheet, empty }: { sheet: SheetState; empty: boolean }): React.ReactElement {
  const pane = useRef<HTMLDivElement>(null);
  const [paneWidth, setPaneWidth] = useState(800);
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setPaneWidth(el.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  if (empty) {
    return (
      <div className="preview-pane preview-empty" ref={pane}>
        Type chords to see the sheet
      </div>
    );
  }

  const layout = sheet.layout;
  const size = layout.format.size;
  const pad = paneWidth < 500 ? 24 : 48;
  const zoom = Math.min(1.4, Math.max(0.25, (paneWidth - pad) / size.width));
  const transpose = sheet.doc.transpose;
  let caption = layout.length;
  if (transpose !== 0) {
    const shift = transpose > 0 ? `+${transpose}` : String(transpose);
    const key = sheet.doc.details.key;
    caption += key ? ` · Transposed ${shift} (${keyName(transposeKey(key, transpose))})` : ` · Transposed ${shift}`;
  }

  return (
    <div className="preview-pane" ref={pane}>
      <div className="preview-caption" data-qa="length">
        {caption}
      </div>
      {layout.pages.map((page) => (
        <div className="paper" key={page.index} style={{ width: Math.round(size.width * zoom), height: Math.round(size.height * zoom) }}>
          <SheetPage layout={layout} page={page} marks={sheet.marksSettled} id={`p${page.index}`} width="100%" height="100%" />
        </div>
      ))}
    </div>
  );
}
