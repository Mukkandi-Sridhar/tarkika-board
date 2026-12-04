# Contributing to Tarkika Board

Thank you for helping. Tarkika Board is a whiteboard for people who teach with a pen, so every change is judged by one question: **does it make teaching smoother?**

## Get it running

```bash
git clone https://github.com/Mukkandi-Sridhar/tarkika-board.git
cd tarkika-board
npm install
npm start          # builds and opens the app
```

On a Mac, `npm run build` also compiles the small Swift helper that reads handwriting (Apple Vision) and renders PDFs (PDFKit). It needs the Xcode command-line tools (`xcode-select --install`). On Windows and Linux the helper is skipped.

## Before you open a pull request

```bash
npm test                       # unit tests
node tests/e2e/launch.mjs      # opens the app, draws, saves, reopens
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
| `native/` | The macOS helper (Swift) |
| `tests/` | Unit tests (Vitest), app tests (Playwright + Electron), handwriting test set |

## House rules

- **Never lose a teacher's work.** Storage writes are atomic, boards are plain JSON, and anything that deletes must be undoable.
- **The pen comes first.** Nothing may add latency to drawing. Measure before and after if you touch `board.ts`.
- **Offline, no accounts, no tracking.** The app must work forever without the internet.
- **Plain words in the UI.** Write for a teacher, not a programmer.

## Good first contributions

- **Handwriting reading on Windows**, using the built-in Windows ink recogniser. Today it only works on macOS.
- **PDF import on Windows and Linux**, for example with pdf.js.
- A **Linux build** (AppImage).
- **Translations** of the interface.
- More ready-made diagrams in `src/renderer/engine/diagrams.ts`.

Please open an issue before starting something large, so we can agree on the approach first.
