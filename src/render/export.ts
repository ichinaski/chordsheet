// Page images: each page as a PNG, drawn from a standalone SVG with the fonts embedded. Loaded on first use.

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SheetLayoutResult } from '../model/pages';
import { FONT } from '../model/metrics';
import { fileStem, pageFileName } from '../model/text';
import { fontDataUrls } from './fonts';
import { downloadBlob } from './files';
import { SheetPage } from './SheetPage';

/** Pixels per point in page images: 3 is about 216 dpi, sharp enough to print. */
const PNG_SCALE = 3;

/** One page as a standalone SVG document, with both fonts embedded so it draws the same anywhere. */
export async function pageSvg(layout: SheetLayoutResult, index: number): Promise<string> {
  const fonts = await fontDataUrls();
  const page = layout.pages[index]!;
  const markup = renderToStaticMarkup(React.createElement(SheetPage, { layout, page, marks: false, id: `x${index}` }));
  const style =
    `<style>@font-face{font-family:"${FONT.family}";src:url(${fonts.script}) format("opentype");}` +
    `@font-face{font-family:"${FONT.symbolFamily}";src:url(${fonts.text}) format("opentype");}</style>`;
  return markup.replace(/^<svg([^>]*)>/, `<svg$1>${style}`);
}

async function pagePng(layout: SheetLayoutResult, index: number): Promise<Blob> {
  const svg = await pageSvg(layout, index);
  const size = layout.format.size;
  const image = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The page image could not be drawn.'));
      image.src = url;
    });
    // Fonts inside an SVG image load asynchronously in some browsers; give them a frame.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(size.width * PNG_SCALE);
    canvas.height = Math.round(size.height * PNG_SCALE);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('The page image could not be drawn.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The page image could not be saved.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Downloads every page as a PNG: "name.png", or "name – Page N.png" for each of several pages. */
export async function exportPngs(layout: SheetLayoutResult, title: string): Promise<number> {
  const stem = fileStem(title);
  const count = layout.pages.length;
  for (let i = 0; i < count; i++) {
    downloadBlob(await pagePng(layout, i), pageFileName(stem, i + 1, count));
  }
  return count;
}
