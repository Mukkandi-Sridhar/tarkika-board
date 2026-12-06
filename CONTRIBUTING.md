# Contributing to Tarkika Board

Thank you for helping. Tarkika Board is a whiteboard for people who teach with a pen, so every change is judged by one question: **does it make teaching smoother?**

## Get it running

```bash
git clone https://github.com/Mukkandi-Sridhar/tarkika-board.git
cd tarkika-board
npm install
npm start          # builds and opens the app
```

`npm run build` also compiles a small native helper that reads handwriting:

- **Mac:** Swift (`native/helper.swift`): Apple Vision reads a picture of the ink, PDFKit renders PDFs. Needs the Xcode command-line tools (`xcode-select --install`).
- **Windows:** C# (`native/windows/`): the Windows ink recogniser reads the pen strokes themselves. Needs the [.NET 8 SDK](https://dotnet.microsoft.com/download); it builds `build/native/win-<arch>/tkb-helper.exe` for your PC (`TKB_HELPER_ARCHES=x64,arm64` builds both, as `npm run dist:win` does). Without the SDK the helper is skipped and handwriting reading is off.
- **Linux:** no helper yet.

Both helpers speak the same protocol: `serve` reads one JSON request per line and answers one JSON line, `{lines: [{text, confidence, alternatives, box}]}` with the box normalised to the picture. The Mac reads `{cmd: "ocr", path}`; Windows reads `{cmd: "ink", width, height, strokes, path}` (strokes in the picture's pixels; it falls back to Windows OCR on the picture if no handwriting recogniser is installed).

## Before you open a pull request

```bash
npm test                       # unit tests
node tests/e2e/launch.mjs      # opens the app, draws, saves, reopens
node tests/e2e/handwriting.mjs # known pen strokes → text, by hand and auto-convert (Mac and Windows)
npm run test:e2e               # the full app suites (macOS)
```

All of them must pass. If you change how something behaves, add or change a test that shows it.

## How the code is laid out

| Folder | What lives there |
| --- | --- |
| `src/main/` | Electron main process: windows, files, crash-safe storage, the native helper |
| `src/renderer/engine/` | The board itself: ink, rendering, undo store, auto-convert, shapes. No React. |
| `src/renderer/ui/` | React UI: toolbars, panels, dialogs |
| `src/shared/` | The board file format and the API between the two processes |
| `native/` | The native helpers: macOS (Swift, `helper.swift`) and Windows (C#, `windows/`) |
| `tests/` | Unit tests (Vitest), app tests (Playwright + Electron), handwriting test set |

## House rules

- **Never lose a teacher's work.** Storage writes are atomic, boards are plain JSON, and anything that deletes must be undoable.
- **The pen comes first.** Nothing may add latency to drawing. Measure before and after if you touch `board.ts`.
- **Offline, no accounts, no tracking.** The app must work forever without the internet.
- **Plain words in the UI.** Write for a teacher, not a programmer.

## Good first contributions

- **Handwriting reading on a real Windows pen**: it is tested with generated strokes; tell us how it reads your writing.
- **PDF import on Windows and Linux**, for example with pdf.js.
- A **Linux build** (AppImage).
- **Translations** of the interface.
- More ready-made diagrams in `src/renderer/engine/diagrams.ts`.

Please open an issue before starting something large, so we can agree on the approach first.
