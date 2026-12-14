# Opening a sheet in ChordSheet from another app

ChordSheet has no backend. Another app (ChordWave first) opens a sheet by linking to ChordSheet with the whole sheet in the URL hash. This file is the contract for that link. The code behind it is `src/model/share.ts` (link) and `src/model/text.ts` (header lines), and `tests/chordwave.test.ts` checks it with a sheet shaped like ChordWave's.

## The link

```
https://chordsheet.ichinaski.com/#s=1.<data>&t=<transpose>&style=<key>:<value>,<key>:<value>
```

Everything is in the hash, so it never reaches a server and the page path doesn't matter. Only `s` is required.

`s` is the sheet text (described below), encoded as a version, a dot, and base64url without padding. Version `1` is the UTF-8 text compressed with `deflate-raw`, which is what you should send. Version `0` is the plain UTF-8 text, accepted but much longer. A damaged or unknown value shows an error in ChordSheet instead of the sheet.

`t` is a transposition in semitones, a whole number from -11 to 11 (anything else is clamped). Leave it out for 0.

`style` holds the sheet's own layout values as comma-separated `key:value` pairs. Leave it out to use the reader's defaults, which is usually right. Unknown keys and values are ignored.

| Key | Values (default first) |
|---|---|
| `paper` | `automatic`, `a4`, `letter` |
| `orientation` | `portrait`, `landscape` |
| `fontSize` | `medium`, `small`, `large`, `extraLarge` |
| `rowGap` | `medium`, `small`, `large` |
| `fitToOnePage` | `to85`, `off`, `to90`, `to80`, `to75`, `to70` |
| `showsTitle`, `showsArtist`, `showsNotes`, `pageNumbers` | `true`, `false` |
| `layout` | `normal`, `compact` |
| `majorSeventh` | `maj7`, `delta`, `capitalM` |
| `minor` | `m`, `mi`, `minus` |
| `chordsAs` | `letters`, `roman` (Roman numerals need a `Key:`) |

Encoding in the browser, the same as ChordSheet does it:

```ts
async function chordSheetUrl(base: string, text: string): Promise<string> {
  const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const data = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${base}#s=1.${data}`;
}
```

Open it with a plain link or `window.open(url, '_blank')`. Opening a sheet doesn't overwrite the sheet the user had in ChordSheet until they edit the new one.

## The sheet text

Header lines come first, then a blank line, then the body. The header lines are `Title:`, `Artist:`, `Notes:` and `Key:`, all optional. `Notes:` is one free line printed at the top right, the place for tempo, feel or capo (`Notes: ♩ = 120 · Capo 2`). `Key:` takes forms like `G`, `Bbm`, `F# minor`; it drives Roman numerals and spelling and is never printed. Other `Label: value` lines at the top, like `Tempo: 120`, are dropped when the link opens, so new fields on the sending side don't break older ChordSheets. Put anything the reader should see in `Notes:`.

The body is written one row per line:

```
Title: Blue Bossa
Artist: Kenny Dorham
Notes: ♩ = 140 · Bossa
Key: Cm

[Intro]
| Cm7 | Fm7 | Dm7b5 | G7 |

[A]
|: Cm7 | % | Fm7 | % |
| Dm7b5 G7 | Cm7 | 1. N.C. | G7 :|
| 2. Cm7 | Cm7 |.
```

`[Name]` starts a section and blank lines add space. `|` separates bars, and a row of up to 4 bars fills the width evenly (ChordWave's 4 bars per row is a good fit). `||` is a double bar, `|.` a final bar, `|:` and `:|` repeats (`:| x3` for more passes), and `1.` `2.` before a chord start endings. Several chords in a bar share it evenly; `C / / G` gives C three beats and G one. `%` repeats the previous bar, `N.C.` is no chord, `| |` is an empty bar. A time signature like `3/4` can start a bar. Text in double quotes prints as a note.

Chords are a root (`C`, `Bb`, `F#`), a quality and an optional `/bass`. ChordSheet reads all of ChordWave's suffixes: `m 7 maj7 m7 dim dim7 m7b5 aug sus2 sus4 7sus4 6 m6 add9 madd9 9 maj9 m9 m(maj7) 6/9 11 m11 13 7b9 7#9 7#5 7b5 7alt 9sus4 maj7#11 5`, and more (`^`, `-7`, `ø`, `7(#5,#9)`). Spelling is kept as sent. The `?` button in the app has the complete guide, with a drawn example for each rule (`src/model/syntaxGuide.ts`).

Anything ChordSheet can't read is marked as an error in the editor and the sheet still opens, so a bad chord never loses the rest.

## Length

Browsers handle hashes far longer than any chord sheet, so there is no practical limit. Compressed, a full song is usually a few hundred characters. Keep the link out of places that cut URLs short, like some chat previews.
