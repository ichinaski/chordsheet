# Development

## Setup

You need Node.js (`.node-version` pins 24).

```sh
git clone https://github.com/ichinaski/chordsheet.git
cd chordsheet
npm install
npm run dev
```

The dev server runs at http://localhost:5173. `npm run build` writes a static site to `dist/`, which works when served from any path.

## Tests

`npm test` runs the unit tests with Vitest. Many of them are ported from Holst's own tests. `npm run typecheck` runs `tsc --noEmit` on its own.

`npm run e2e` builds the site, serves it and drives the app in headless Chrome, using `playwright-core` and your installed Chrome. It can also render a folder of Holst test sheets and compare each page with a reference image exported from Holst:

```sh
node scripts/e2e.mjs --fixtures <dir> --refs <dir> --out <dir>
```

This writes an overlay image per page, with the reference in red and ChordSheet's page in blue, plus a score for how well the ink matches. The test sheets aren't part of this repo.

## Code

`src/model` is the engine, plain TypeScript with no DOM: the parser, chord grammar, key finder, chord display (transposition, Roman numerals, spelling), layout, pagination and the header row. Each file names the Holst source it ports.

`src/render` draws a page as SVG in points (`SheetPage.tsx`), loads the fonts, measures text and makes the page images. `src/components` and `src/state` are the React UI and the sheet library.

Text is measured by the browser with a canvas once the fonts load. Without a measurer, as in the unit tests, widths come from a character width table scaled for Petaluma Script.

## Storage and links

Every sheet is saved in `localStorage` as you type (`src/state/library.ts`). Each tab remembers which sheet it has open, so a reload brings it back. Browsers may clear this storage, Safari after a week without a visit, which is why sheets can also be saved as `.chordsheet` files. These are JSON with the full text, the transposition and the sheet's own settings.

Every edit also updates the link. The text is compressed into the URL hash along with the transposition and settings, so it never reaches a server. [INTEGRATION.md](INTEGRATION.md) describes the link format. Older links in the `#/sheet?s=…` form still open.
