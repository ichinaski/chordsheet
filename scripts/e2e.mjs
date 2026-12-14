// End-to-end check in headless Chrome (playwright-core and the installed Chrome; no browser download).
//
//   node scripts/e2e.mjs                 builds, serves dist/ and runs the app checks
//   node scripts/e2e.mjs --fixtures DIR  also renders Holst's testset sheets (DIR/*.holst/song.json) and
//                                        writes each page to OUT (default ./e2e-out) for comparison
//   --refs DIR                           with --fixtures: reference page images (NAME-pN.png) to overlay;
//                                        writes NAME-pN-overlay.png (reference red, ours blue) and a score
//
// Exits non-zero when a check fails.

import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const fixtures = option('--fixtures');
const refs = option('--refs');
const out = resolve(option('--out') ?? 'e2e-out');
const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

let failures = 0;
function check(ok, label) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures++;
}

function base64Url(text) {
  return Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** The fixture's sheet as our link: header lines, body, transposition and style. */
function fixtureHash(dir) {
  const json = JSON.parse(readFileSync(join(dir, 'song.json'), 'utf8'));
  const doc = json.document ?? json;
  const sheet = doc.sheet ?? {};
  const lines = [];
  if (sheet.title) lines.push(`Title: ${sheet.title}`);
  if (sheet.artist) lines.push(`Artist: ${sheet.artist}`);
  if (sheet.notes) lines.push(`Notes: ${sheet.notes}`);
  if (doc.key?.tonic) {
    const pc = doc.key.tonic.rawValue;
    const minor = doc.key.mode === 'minor';
    lines.push(`Key: ${(minor ? SHARP_NAMES : NAMES)[pc]}${minor ? 'm' : ''}`);
  }
  const text = (lines.length ? `${lines.join('\n')}\n\n` : '') + (sheet.body ?? '');
  let hash = `#s=0.${base64Url(text)}`;
  if (sheet.transpose) hash += `&t=${sheet.transpose}`;
  const style = Object.entries(sheet.style ?? {}).map(([k, v]) => `${k}:${v}`);
  if (style.length) hash += `&style=${style.join(',')}`;
  return hash;
}

async function waitForSheet(page) {
  await page.waitForFunction(() => document.fonts.status === 'loaded' && document.querySelector('.paper svg, .preview-empty'));
  // The layout measures again once the fonts are in; let it settle.
  await page.waitForTimeout(900);
}

async function exportAs(page, item) {
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

async function sheetMenu(page, item) {
  await page.locator('[data-qa=sheet-menu]').click();
  if (item) await page.getByRole('menuitem', { name: item }).click();
}

/** Recent sheets kept in the browser, New Sheet, reloads, and .chordsheet files out and back in. */
async function libraryChecks(browser) {
  const context = await browser.newContext({ locale: 'en-GB', acceptDownloads: true });
  const page = await context.newPage();
  await page.goto(BASE);
  await waitForSheet(page);
  const editor = page.locator('[data-qa=editor]');
  const title = page.locator('.text-input').first();

  await title.fill('First Song');
  await editor.fill('| C | G |');
  await page.waitForTimeout(700);
  await sheetMenu(page, 'New Sheet');
  await page.waitForTimeout(700);
  check((await editor.inputValue()) === '' && (await title.inputValue()) === '' && !page.url().includes('#'), 'New Sheet starts empty');
  await title.fill('Second Song');
  await editor.fill('| D | A |');
  await page.waitForTimeout(700);

  await sheetMenu(page);
  const recent = await page.locator('[data-qa=recent-sheet]').allTextContents();
  check(recent.length === 1 && recent[0].includes('First Song'), `Recent lists the other sheet (${JSON.stringify(recent)})`);
  await page.locator('[data-qa=recent-sheet]').first().click();
  await page.waitForTimeout(700);
  check((await editor.inputValue()) === '| C | G |' && (await title.inputValue()) === 'First Song', 'a recent sheet opens');

  // A reload reopens this tab's sheet, not a copy.
  await page.reload();
  await waitForSheet(page);
  check((await title.inputValue()) === 'First Song', 'reload keeps the sheet');
  await sheetMenu(page, 'All Sheets…');
  const all = await page.locator('[data-qa=sheets-list] .sheets-title').allTextContents();
  check(all.length === 2, `no duplicate after reload (${JSON.stringify(all)})`);
  await page.keyboard.press('Escape');

  // A fresh tab with no link opens the most recent sheet.
  const other = await context.newPage();
  await other.goto(BASE);
  await waitForSheet(other);
  check((await other.locator('.text-input').first().inputValue()) === 'First Song', 'a new tab opens the most recent sheet');
  await other.close();

  // Two tabs on one sheet: the second tab's edit goes to a copy, and the first tab's work stays.
  {
    const tabB = await context.newPage();
    await tabB.goto(BASE);
    await waitForSheet(tabB);
    await editor.fill('| C | G | Am |');
    await page.waitForTimeout(300);
    await tabB.locator('[data-qa=editor]').fill('| C | G | F |');
    await tabB.waitForTimeout(700);
    const kept = await page.evaluate(() => {
      const index = JSON.parse(localStorage.getItem('chordsheet.sheets'));
      return index.map((s) => JSON.parse(localStorage.getItem(`chordsheet.sheet.${s.id}`)).text).filter((t) => t.includes('First Song'));
    });
    check(
      kept.length === 2 && kept.some((t) => t.endsWith('| C | G | Am |')) && kept.some((t) => t.endsWith('| C | G | F |')),
      `a second tab's edit doesn't overwrite the first (${JSON.stringify(kept)})`,
    );
    await tabB.close();
    await editor.fill('| C | G |');
    await page.waitForTimeout(700);
  }

  // Save a .chordsheet file, then open it back.
  await page.getByRole('button', { name: 'Sheet settings' }).click();
  await page.locator('[aria-label="Transpose up"]').click();
  await page.waitForTimeout(700);
  const [download] = await Promise.all([page.waitForEvent('download'), sheetMenu(page, 'Save .chordsheet')]);
  const path = await download.path();
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  check(download.suggestedFilename() === 'first-song.chordsheet' && saved.format === 'chordsheet' && saved.transpose === 1, `Save .chordsheet (${download.suggestedFilename()})`);

  const fresh = await browser.newContext({ locale: 'en-GB' });
  const page2 = await fresh.newPage();
  await page2.goto(BASE);
  await waitForSheet(page2);
  const [chooser] = await Promise.all([page2.waitForEvent('filechooser'), sheetMenu(page2, 'Open .chordsheet…')]);
  await chooser.setFiles(path);
  await page2.waitForTimeout(900);
  check(
    (await page2.locator('.text-input').first().inputValue()) === 'First Song' && page2.url().includes('t=1'),
    'Open .chordsheet brings back the sheet and its transposition',
  );
  // Opening the same file again doesn't add it twice.
  const [chooser2] = await Promise.all([page2.waitForEvent('filechooser'), sheetMenu(page2, 'Open .chordsheet…')]);
  await chooser2.setFiles(path);
  await page2.waitForTimeout(500);
  await sheetMenu(page2, 'All Sheets…');
  check((await page2.locator('[data-qa=sheets-list] .sheets-title').count()) === 1, 'the same file opens once in the library');

  // Delete from All Sheets asks in the row first.
  await page2.getByRole('button', { name: 'Delete First Song' }).click();
  await page2.getByRole('button', { name: 'Delete', exact: true }).click();
  await page2.waitForTimeout(700);
  check((await page2.locator('.sheets-empty').count()) === 1 && (await page2.locator('.text-input').first().inputValue()) === '', 'deleting the open sheet starts a new one');
  await fresh.close();
  await context.close();
}

/** Mobile viewport: Edit/Preview tabs, collapsible details, settings bottom sheet, syntax guide, no horizontal overflow. */
async function mobileChecks(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // Empty sheet opens on Edit tab with tabs visible and no horizontal overflow.
  await page.goto(BASE);
  await waitForSheet(page);
  check(await page.locator('[data-qa=view-tabs]').isVisible(), 'mobile shows Edit/Preview tabs');
  check(await page.locator('[data-qa=editor]').isVisible(), 'mobile blank sheet starts on Edit tab');
  check(!(await page.locator('.preview-column').isVisible()), 'mobile hides Preview while Edit tab is active');
  const editOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!editOverflow, 'mobile Edit tab has no horizontal overflow');

  // Details are collapsed by default on mobile and expand on tap.
  check(await page.locator('[data-qa=details-toggle]').isVisible(), 'mobile shows Details toggle');
  check((await page.locator('#field-title').count()) === 0, 'mobile Details start collapsed');
  await page.locator('[data-qa=details-toggle]').click();
  check(await page.locator('#field-title').isVisible(), 'mobile Details expand when tapped');
  await page.locator('#field-title').fill('Mobile Song');
  await page.locator('[data-qa=editor]').fill('[Verse]\n| C | Am | F | G |');
  await page.waitForTimeout(700);

  // Switching to Preview shows the rendered sheet fitted to the viewport.
  await page.locator('[data-qa=tab-preview]').click();
  await page.waitForTimeout(200);
  check(await page.locator('.paper svg').isVisible(), 'mobile Preview tab renders the sheet');
  check(!(await page.locator('[data-qa=editor]').isVisible()), 'mobile hides Edit while Preview tab is active');
  const paperFits = await page.evaluate(() => {
    const paper = document.querySelector('.paper');
    return paper ? paper.getBoundingClientRect().width <= window.innerWidth : false;
  });
  check(paperFits, 'mobile preview page fits within viewport width');

  // Export menu stays within narrow mobile viewport.
  await page.getByRole('button', { name: 'Export' }).click();
  const exportMenuFits = await page.evaluate(() => {
    const m = document.querySelector('.menu');
    if (!m) return false;
    const r = m.getBoundingClientRect();
    return r.left >= 0 && r.right <= window.innerWidth;
  });
  check(exportMenuFits, 'mobile Export menu stays within viewport width');
  await page.keyboard.press('Escape');

  // Settings opens as a bottom sheet dialog, stacked ConfirmDialog Escape only closes the confirm, and Escape closes Settings.
  await page.getByRole('button', { name: 'Sheet settings' }).click();
  check(await page.locator('[data-qa=settings-sheet]').isVisible(), 'mobile Settings opens as a bottom sheet');
  await page.locator('[aria-label="Transpose up"]').click();
  await page.locator('[data-qa=setting-minor]').selectOption('minus');
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: 'Save as Defaults' }).click();
  check(await page.getByRole('alertdialog').isVisible(), 'mobile Save as Defaults opens confirm over Settings');
  await page.keyboard.press('Escape');
  check((await page.getByRole('alertdialog').count()) === 0 && (await page.locator('[data-qa=settings-sheet]').isVisible()), 'Escape closes only confirm dialog, keeping Settings open');
  await page.keyboard.press('Escape');
  check((await page.locator('[data-qa=settings-sheet]').count()) === 0, 'mobile Settings closes on Escape');

  // Syntax guide renders full-screen stacked without overflow.
  await page.getByRole('button', { name: 'Syntax guide' }).click();
  check(await page.locator('.modal-card.guide').isVisible(), 'mobile Syntax guide opens');
  const guideFits = await page.evaluate(() => {
    const card = document.querySelector('.modal-card.guide');
    return card ? card.getBoundingClientRect().width <= window.innerWidth : false;
  });
  check(guideFits, 'mobile Syntax guide fits within viewport width');
  await page.getByRole('button', { name: 'Close syntax guide' }).click();
  check((await page.locator('.modal-card.guide').count()) === 0, 'mobile Syntax guide closes');

  // Opening a shared link on mobile defaults to Preview tab.
  const shared = await context.newPage();
  await shared.goto(`${BASE}#s=0.${base64Url('Title: Shared Gig\n\n| C | G | Am | F |')}`);
  await waitForSheet(shared);
  check(await shared.locator('.paper svg').isVisible(), 'mobile shared link opens on Preview tab');
  await shared.close();

  check(errors.length === 0, `mobile has no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await context.close();
}

async function run() {
  execSync('npx vite build --logLevel warn', { stdio: 'inherit' });
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
  await new Promise((r) => setTimeout(r, 1500));
  const executablePath = CHROME_PATHS.find((p) => existsSync(p));
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    // en-GB: Automatic paper is A4, as on the Mac that exported the references.
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, locale: 'en-GB' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    // Typing shows the sheet and writes the link.
    await page.goto(BASE);
    await waitForSheet(page);
    check(await page.locator('.preview-empty').isVisible(), 'empty sheet shows the hint');
    check((await page.locator('[data-qa=setting-minor]').count()) === 0, 'settings start closed');
    await page.locator('[data-qa=editor]').fill('Title: Test Song\nArtist: Someone\n\n[Verse]\n| C | Am | F | G |\n| Dm7 G7 | Cmaj8 ||');
    await page.locator('[data-qa=editor]').press('End');
    await page.locator('.text-input').first().click();
    await page.waitForTimeout(1200);
    check((await page.locator('.text-input').first().inputValue()) === 'Test Song', 'Title line moves into the Title field');
    check(!(await page.locator('[data-qa=editor]').inputValue()).includes('Title:'), 'header lines leave the text');
    check((await page.locator('.paper svg').count()) === 1, 'one page in the preview');
    check(/#s=1\./.test(page.url()), 'the link carries the sheet');
    check((await page.locator('[data-qa=issues]').textContent())?.includes('unknown chord') ?? false, 'issues list shows the error');
    check((await page.locator('.screen-mark').count()) > 0, 'preview marks the error');

    // The link reopens the same sheet.
    const link = page.url();
    const page2 = await context.newPage();
    await page2.goto(link);
    await waitForSheet(page2);
    check((await page2.locator('[data-qa=editor]').inputValue()).includes('Dm7 G7'), 'the link opens the sheet');
    check((await page2.locator('.text-input').first().inputValue()) === 'Test Song', 'the link keeps the title');
    await page2.close();

    // Harmonics links open too.
    await page.goto(`${BASE}#/sheet?s=0.${base64Url('Title: Old Link\n\n| G | C |')}`);
    await waitForSheet(page);
    check((await page.locator('.text-input').first().inputValue()) === 'Old Link', 'Harmonics links open');

    // Transposing and a setting go into the link.
    await page.getByRole('button', { name: 'Sheet settings' }).click();
    await page.locator('[aria-label="Transpose up"]').click();
    await page.locator('[data-qa=setting-minor]').selectOption('minus');
    await page.waitForTimeout(900);
    check(page.url().includes('t=1') && page.url().includes('style=minor:minus'), 'transpose and style go into the link');
    check((await page.locator('[data-qa=length]').textContent())?.includes('Transposed +1') ?? false, 'caption shows the transposition');

    // Errors ask before printing.
    await page.locator('[data-qa=editor]').fill('| C | Xq7 |');
    await page.waitForTimeout(800);
    await exportAs(page, 'PDF…');
    check(await page.getByRole('alertdialog').isVisible(), 'errors ask before printing');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // The syntax guide draws its examples.
    await page.getByRole('button', { name: 'Syntax guide' }).click();
    check((await page.locator('.guide-example-sheet svg').count()) >= 10, 'syntax guide renders examples');
    await page.keyboard.press('Escape');

    // PNG export and printing produce pages.
    await page.locator('[data-qa=editor]').fill('| C | G |');
    await page.waitForTimeout(800);
    const [download] = await Promise.all([page.waitForEvent('download'), exportAs(page, 'PNG Images')]);
    check(download.suggestedFilename() === 'old-link.png', `PNG export (${download.suggestedFilename()})`);

    // Printing puts every page, at its size, in the print area, and names the PDF after the title.
    await page.evaluate(() => {
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
        const size = [...document.querySelectorAll('style')].map((s) => s.textContent).find((t) => t.includes('@page'));
        window.__printed = { pages: document.querySelectorAll('.print-root svg').length, title: document.title, size };
      };
    });
    await exportAs(page, 'PDF…');
    await page.waitForFunction(() => window.__printed);
    const printed = await page.evaluate(() => window.__printed);
    await page.waitForTimeout(100);
    check(printed.pages === 1 && printed.title === 'Old Link' && /size: 595\.28pt 841\.89pt/.test(printed.size ?? ''), `print area (${JSON.stringify(printed)})`);
    // While the print area is up, Chrome prints it as one A4 page.
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    const mediaBoxes = pdf.match(/\/MediaBox\s*\[[^\]]*\]/g) ?? [];
    const box = (mediaBoxes[0] ?? '').match(/[\d.]+/g)?.map(Number) ?? [];
    check(mediaBoxes.length === 1 && Math.abs(box[2] - 595.28) < 1 && Math.abs(box[3] - 841.89) < 1, `PDF has one A4 page (${mediaBoxes.join(' ')})`);
    await page.mouse.click(5, 300);
    await page.waitForTimeout(200);
    const cleared = [await page.locator('.print-root').count(), await page.title()];
    check(cleared[0] === 0 && cleared[1] === 'ChordSheet', `print area cleared afterwards (${cleared})`);
    // Header lines typed and finished with Return, pasted, and undone (a fresh page each, so nothing is kept).
    {
      const freshContext = await browser.newContext({ locale: 'en-GB', permissions: ['clipboard-read', 'clipboard-write'] });
      const fresh = await freshContext.newPage();
      await fresh.goto(BASE);
      await waitForSheet(fresh);
      const editor = fresh.locator('[data-qa=editor]');
      const titleField = fresh.locator('.text-input').first();
      await editor.click();
      await fresh.keyboard.type('Title: Typed');
      await fresh.keyboard.press('Enter');
      await fresh.waitForTimeout(100);
      await fresh.keyboard.type('| C |');
      await fresh.waitForTimeout(100);
      const typed = [await titleField.inputValue(), await editor.inputValue()];
      check(typed[0] === 'Typed' && typed[1] === '| C |', `Return takes the header line (${JSON.stringify(typed)})`);

      // Undo the chords, then the take: the line comes back and the field empties.
      for (let i = 0; i < 10 && !(await editor.inputValue()).startsWith('Title:'); i++) {
        await fresh.keyboard.press('ControlOrMeta+z');
        await fresh.waitForTimeout(50);
      }
      const undone = [await titleField.inputValue(), await editor.inputValue()];
      check(undone[0] === '' && undone[1].startsWith('Title: Typed'), `Undo puts the line and the field back (${JSON.stringify(undone)})`);
      await fresh.keyboard.press('ControlOrMeta+Shift+z');
      await fresh.waitForTimeout(100);
      const redone = [await titleField.inputValue(), await editor.inputValue()];
      check(redone[0] === 'Typed' && redone[1] === '', `Redo takes it again (${JSON.stringify(redone)})`);

      await editor.fill('');
      await titleField.fill('');
      await editor.focus();
      await fresh.evaluate(() => navigator.clipboard.writeText('Title: Pasted\nArtist: X\n\n| C | D |'));
      await fresh.keyboard.press('ControlOrMeta+v');
      await fresh.waitForTimeout(150);
      const pasted = [await titleField.inputValue(), await editor.inputValue()];
      check(pasted[0] === 'Pasted' && pasted[1] === '| C | D |', `a pasted header is taken (${JSON.stringify(pasted)})`);

      // Leaving the editor takes the last line too, and Undo afterwards gives back exactly the typed text.
      await editor.fill('Artist: Z');
      await titleField.click();
      await fresh.waitForTimeout(100);
      const artistField = fresh.locator('.text-input').nth(1);
      const blurred = [await artistField.inputValue(), await editor.inputValue()];
      check(blurred[0] === 'Z' && blurred[1] === '', `leaving the editor takes the header (${JSON.stringify(blurred)})`);
      check(await titleField.evaluate((el) => el === document.activeElement), 'focus stays where it went');
      await editor.click();
      await fresh.keyboard.press('ControlOrMeta+z');
      await fresh.waitForTimeout(100);
      const blurUndo = [await artistField.inputValue(), await editor.inputValue()];
      check(blurUndo[0] === 'X' && blurUndo[1] === 'Artist: Z', `Undo after leaving puts the text and the earlier Artist back (${JSON.stringify(blurUndo)})`);
      await freshContext.close();
    }

    // Printing from the browser's own menu has the pages too.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    const menuPrint = [await page.locator('.print-root svg').count(), await page.title()];
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    const afterMenu = [await page.locator('.print-root').count(), await page.title()];
    check(menuPrint[0] === 1 && menuPrint[1] === 'Old Link' && afterMenu[0] === 0 && afterMenu[1] === 'ChordSheet', `browser menu printing (${menuPrint} / ${afterMenu})`);

    await libraryChecks(browser);
    await mobileChecks(browser);

    check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

    if (fixtures) await renderFixtures(context, fixtures);
    await context.close();
  } finally {
    await browser.close();
    server.kill();
  }
}

async function renderFixtures(context, dir) {
  mkdirSync(out, { recursive: true });
  const page = await context.newPage();
  // Tall enough for a whole page in the preview, so the capture never cuts it.
  await page.setViewportSize({ width: 1600, height: 2600 });
  const scores = [];
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.holst')).sort()) {
    const stem = name.replace(/\.holst$/, '');
    await page.goto('about:blank');
    await page.goto(BASE + fixtureHash(join(dir, name)));
    await waitForSheet(page);
    const count = await page.locator('.paper svg').count();
    const caption = await page.locator('[data-qa=length]').textContent();
    for (let i = 0; i < count; i++) {
      const file = join(out, `${stem}-p${i + 1}.png`);
      // A copy of the page at exactly 1 CSS px per point, on top of everything, so the capture has no rounding.
      const size = await page.evaluate((index) => {
        const svg = document.querySelectorAll('.paper svg')[index];
        const [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
        const copy = svg.cloneNode(true);
        copy.setAttribute('width', `${w}px`);
        copy.setAttribute('height', `${h}px`);
        copy.querySelectorAll('.screen-mark').forEach((m) => m.remove());
        const holder = document.createElement('div');
        holder.id = 'e2e-page';
        holder.style.cssText = 'position:fixed;left:0;top:0;z-index:999;background:#fff';
        holder.appendChild(copy);
        document.body.appendChild(holder);
        return { w, h };
      }, i);
      await page.screenshot({ path: file, clip: { x: 0, y: 0, width: size.w, height: size.h } });
      await page.evaluate(() => document.getElementById('e2e-page')?.remove());
      if (refs) {
        const ref = join(refs, `${stem}-p${i + 1}.png`);
        if (!existsSync(ref)) {
          scores.push(`${stem} p${i + 1}: no reference page (we have ${count})`);
          continue;
        }
        const score = await overlay(context, ref, file, join(out, `${stem}-p${i + 1}-overlay.png`));
        scores.push(`${stem} p${i + 1}: ink match ${(score * 100).toFixed(1)}% (within 2 px)`);
      }
    }
    const refPages = refs ? readdirSync(refs).filter((f) => f.startsWith(`${stem}-p`) && !f.includes('overlay')).length : null;
    console.log(`${stem}: ${count} page(s)${refPages !== null ? `, Holst ${refPages}` : ''} · ${caption}`);
  }
  if (scores.length) console.log(scores.join('\n'));
  await page.close();
}

/** Draws the reference (red) and ours (blue) over each other; returns the share of ink that has the other's ink within 2 px. */
async function overlay(context, refPath, oursPath, outPath) {
  const page = await context.newPage();
  const toData = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
  const result = await page.evaluate(
    async ([refUrl, oursUrl]) => {
      const load = (src) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = src;
        });
      const [ref, ours] = await Promise.all([load(refUrl), load(oursUrl)]);
      const w = ref.width;
      const h = ref.height;
      const pixels = (img) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h).data;
      };
      const a = pixels(ref);
      const b = pixels(ours);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      const inkA = new Uint8Array(w * h);
      const inkB = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) {
        inkA[p] = a[p * 4] < 128 ? 1 : 0;
        inkB[p] = b[p * 4] < 128 && b[p * 4 + 2] < 128 ? 1 : 0;
      }
      // Ink within 2 px of the other's ink counts as matching: sub-point offsets aren't layout changes.
      const near = (ink, x, y) => {
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && ink[yy * w + xx]) return true;
          }
        return false;
      };
      let inA = 0;
      let matchA = 0;
      let inB = 0;
      let matchB = 0;
      const outImg = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          const i = p * 4;
          const okA = inkA[p] ? near(inkB, x, y) : false;
          const okB = inkB[p] ? near(inkA, x, y) : false;
          if (inkA[p]) (inA++, okA && matchA++);
          if (inkB[p]) (inB++, okB && matchB++);
          // Reference only: red. Ours only: blue. Matching: black.
          const [r, g, bl] = (inkA[p] && okA) || (inkB[p] && okB) ? [0, 0, 0] : inkA[p] ? [230, 40, 40] : inkB[p] ? [40, 90, 230] : [255, 255, 255];
          outImg.data[i] = r;
          outImg.data[i + 1] = g;
          outImg.data[i + 2] = bl;
          outImg.data[i + 3] = 255;
        }
      ctx.putImageData(outImg, 0, 0);
      return { score: (inA ? matchA / inA : 1) * 0.5 + (inB ? matchB / inB : 1) * 0.5, png: c.toDataURL('image/png') };
    },
    [toData(refPath), toData(oursPath)],
  );
  writeFileSync(outPath, Buffer.from(result.png.split(',')[1], 'base64'));
  await page.close();
  return result.score;
}

run()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
    process.exit(failures ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
