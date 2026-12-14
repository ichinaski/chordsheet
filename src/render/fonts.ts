// The page fonts: loaded once, then measured with a canvas so the layout measures what the page draws.

import scriptUrl from '../fonts/PetalumaScript.otf?url';
import textUrl from '../fonts/PetalumaText.otf?url';
import { FONT, setFontMeasurer } from '../model/metrics';


const SIZE = 100;

let ready: Promise<void> | null = null;

/** Loads both faces (declared in styles.css) and sets up the measurer. Resolves even if loading fails. */
export function loadFonts(): Promise<void> {
  ready ??= (async () => {
    try {
      await Promise.all([
        document.fonts.load(`${SIZE}px "${FONT.family}"`, 'C'),
        document.fonts.load(`${SIZE}px "${FONT.symbolFamily}"`, '♭'),
      ]);
    } catch {
      // The layout falls back to width estimates.
      return;
    }
    if (!document.fonts.check(`${SIZE}px "${FONT.family}"`)) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const script = `${SIZE}px "${FONT.family}"`;
    const symbols = `${SIZE}px "${FONT.symbolFamily}"`;
    setFontMeasurer({
      width(text) {
        ctx.font = script;
        return ctx.measureText(text).width / SIZE;
      },
      symbolWidth(glyph) {
        ctx.font = symbols;
        return ctx.measureText(glyph).width / SIZE;
      },
      rightBearing(text) {
        ctx.font = script;
        const m = ctx.measureText(text);
        return Math.max(-1, (m.width - m.actualBoundingBoxRight) / SIZE);
      },
    });
  })();
  return ready;
}

let systemCtx: CanvasRenderingContext2D | null = null;

/** Width in points of screen-only text (problem tags) in the system font. */
export function systemTextWidth(text: string, size: number, weight = 600): number {
  systemCtx ??= document.createElement('canvas').getContext('2d');
  if (!systemCtx) return text.length * size * 0.55;
  systemCtx.font = `${weight} ${size}px ${SYSTEM_FONT}`;
  return systemCtx.measureText(text).width;
}

export const SYSTEM_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif';

/** The fonts as data URLs, for page images drawn outside the document. */
let fontData: Promise<{ script: string; text: string }> | null = null;

/** The fonts as data URLs, read once. */
export function fontDataUrls(): Promise<{ script: string; text: string }> {
  fontData ??= readFontData().catch((error: unknown) => {
    fontData = null;
    throw error;
  });
  return fontData;
}

async function readFontData(): Promise<{ script: string; text: string }> {
  const read = async (url: string) => {
    const blob = await (await fetch(url)).blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  };
  const [script, text] = await Promise.all([read(scriptUrl), read(textUrl)]);
  return { script, text };
}
