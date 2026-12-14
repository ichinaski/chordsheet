# ChordSheet

ChordSheet turns chords typed as plain text into a clean, printable chord sheet. You write `| C | Am | F | G |`, and it lays out bars, repeats, endings and sections in a handwritten-style music font, ready to print or share.

Try it at [chordsheet.ichinaski.com](https://chordsheet.ichinaski.com).

![ChordSheet with the text editor on the left and the printed sheet on the right](docs/images/screenshot.png)

## What it does

Type on the left and the sheet updates on the right. You can transpose, show chords as Roman numerals, pick how chords are spelled, and fit the song onto one page. The `?` button opens a guide to the syntax, with a drawn example of each rule.

When you're done, print it or save it as PDF, download the pages as PNG images, or copy a link. The whole sheet lives in the link, so anyone who opens it sees the same sheet. Your sheets are also kept in the browser as you type, and you can save them as `.chordsheet` files.

[ChordWave](https://github.com/ichinaski/chordwave) uses ChordSheet to show the chords it detects in a recording. Other apps can do the same: see [docs/INTEGRATION.md](docs/INTEGRATION.md).

## How it works

ChordSheet is a static React app with no backend. The text goes through a small engine written in plain TypeScript, and the result is drawn as SVG.

```mermaid
flowchart LR
    text[Sheet text] --> parser[Parser]
    parser --> layout[Layout and pagination]
    layout --> render[SVG pages]
    render --> preview[Preview]
    render --> out[PDF / PNG export]
    text <--> link[Link<br/>compressed in the URL]
    text <--> library[(Browser storage<br/>.chordsheet files)]
```

The parser reads the text into a song made of sections, rows, bars and chords, and reports anything it can't read so the editor can mark it. The layout step places those bars on rows and splits the rows into pages at the chosen paper size. Finally each page is drawn as SVG, which the browser shows as a preview, prints, or turns into images.

The engine is a port of the chord sheet in Holst, a macOS app, and follows its syntax, layout and settings.

The code follows the same split: `src/model` for the engine, `src/render` for drawing and export, and `src/components` and `src/state` for the UI and saved sheets. See [docs/development.md](docs/development.md) to run it locally.

## License

MIT. See [LICENSE](LICENSE). The Petaluma Script and Petaluma Text fonts are © Steinberg Media Technologies GmbH, under the SIL Open Font License 1.1 (`public/fonts/OFL-PetalumaScript.txt`).
