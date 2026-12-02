# Tarkika Board

A pen-first teaching whiteboard for AI classes. It runs on this Mac only: no account, no internet, nothing to log out of.

## Install (iMac Intel and MacBook Neo)

1. Open `release/Tarkika-Board-0.5.2-mac-universal.dmg` and drag **Tarkika Board** into **Applications**.
   The same file runs natively on Intel and Apple Silicon. It needs macOS 13 or newer.
2. The first time, macOS says it can't check the app (it isn't from the App Store). Open **System Settings › Privacy & Security**, scroll down and click **Open Anyway**. You only do this once per Mac.
3. To use it on the other Mac, copy the `.dmg` (AirDrop or USB) and repeat steps 1–2.

## Set up the XP-Pen Deco mini7 V2

In the XP-Pen driver (PenTablet), set the express keys to these keystrokes:

| Key | Keystroke | Does |
|---|---|---|
| K1 | `P` | Pen (press again: next pen preset) |
| K2 | `E` | Eraser (hold = erase only while held) |
| K3 | `⌘ Z` | Undo |
| K4 | `⇧ ⌘ Z` | Redo |
| K5 | `Space` | Hold and drag the pen to scroll |
| K6 | `N` | Glide to a clean page below · next slide when presenting |
| K7 | `L` | Laser pointer (hold = laser only while held) |
| K8 | `K` | Turn what you just wrote into typed text |
| Pen lower button | Right click | Drag = scroll the board · click = quick menu at the pen |
| Pen upper button | Middle click | Same as above |

Every shortcut can be changed in **Settings › Shortcuts**: click Change, then press the express key. **Settings › Pen & tablet** has a live pen test showing pressure, tilt and buttons. If pressure stays at 0.500, allow the XP-Pen driver under **Privacy & Security › Accessibility** and **Input Monitoring**.

## Teaching features

| Feature | How |
|---|---|
| Auto-convert (on by default) | Just write. When you pause (1.6 s by default; Quick, Normal or Relaxed in Settings › Smart shapes), your handwriting becomes typed text at the same size, and you stay in pen mode to keep writing. If you carry on writing next to words that just converted (the next words, the next line, crossing a t, dotting an i), they go back to ink and the whole sentence is read again together. That's more accurate and keeps one size per sentence. Resting the pen mid-word never turns letters into lines. Underlines stay lines. A circle, box or triangle drawn on its own snaps clean after the same pause. That includes circles that start with a curl, slanted boxes, and boxes drawn in two or three strokes. Straight lines only snap if you hold the pen still at the end. Small loops (the "o" in hello) stay letters, drawings stay ink, and a circle drawn around a word stays a circle. The green **Auto** button in the tool rail (or `⇧K`) turns it on or off. `⌘Z` undoes any conversion. |
| Double-tap the board | Built for pen taps: a little wobble is fine. With the pen tool, double-tap the board to switch to **Select** (the tap leaves no dots). In Select or any other tool, double-tap to go back to **Pen**. In Select, double-tapping a text, code or formula block edits it. |
| Handwriting → typed text (now) | Write a word or line, then press `K` (or K8). It converts what you just wrote, or the ink you selected. It uses Apple's on-device recognition, English only, and needs no internet. It knows AI vocabulary and phrases (softmax, RAG, loss function…). "Did you mean" buttons offer the other readings. `⌘Z` brings the ink back. |
| Pen dot | While drawing, the system cursor is replaced by a dot in your pen's colour and size, with a Tarkika ochre ring. The audience sees a small ochre dot where your pen is (Settings › Sharing can turn it off). |
| Sticky arrows | Arrow tool (`A`): start on one shape and end on another. The arrow stays attached when you move either shape. With Smart shapes on, a straight pen line held still between two shapes becomes an attached arrow too. |
| AI diagrams | Side panel › **Diagrams**: neuron, neural network, transformer block, attention matrix, encoder–decoder, RAG pipeline, agent loop, tokens, embedding vector, training loop and loss curve. Click one or drag it onto the board. Every part stays editable. |
| Slides | Side panel › **Slides** › Add slide (`⇧S`) puts a 16:9 slide around what you see. You can rename and reorder slides and add speaker notes. |
| Presenting | `⌘↩` or **Present**. `N` / `→` goes to the next slide and `Shift+N` / `←` to the previous one; `Esc` ends. Your window shows a timer, the next slide and your notes. The Stage window shows only the current slide. |
| PDF import | File › Import PDF (`⇧⌘I`), or drop a PDF on the board. Each page becomes a slide you can write on. |
| Code | `⇧⌘C`: a code block with syntax colours (Python, JavaScript, JSON, Bash). Double-click to edit; Tab indents. |
| Math | `⇧⌘M`: type LaTeX or pick a ready formula (softmax, attention, cross-entropy…). It renders as sharp typeset maths, offline. |

## Teaching in a meeting (keeps the library private)

Click **Open Stage**. In Zoom, Meet or Teams choose **Share › Window › "Tarkika Board — Stage"**. Don't share the whole screen.

- The Stage window shows exactly the area you see on your board, nothing more or less. It keeps your board's shape when you resize it. In full screen, black bars fill any leftover space.
- The audience sees your ink, the laser, the spotlight and your pen's position, live.
- The library, tools, notes and timer stay on your side.
- A small, faint Tarkika mark sits in the corner (Settings › Sharing can turn it off).

## Where your work lives

`~/Documents/Tarkika Board/`

- `Boards/`: one plain JSON file per board.
- `Assets/`: images used on boards.
- `Library/`: the Ship Real AI library (images and `library.json`).
- `Backups/`: one copy of each changed board per day, kept 30 days. Deleted boards go to `Backups/Deleted`.

Saving is automatic and crash-safe. A damaged board file is restored from the newest backup automatically.

## Ship Real AI library

The book's 82 figures and its cover were extracted from the manuscript PDF. Each one was rendered at 300 dpi, cropped to its figure and labelled with its figure number, caption and chapter. To redo it from a new version of the book:

```bash
python3 tools/extract_book_figures.py book-source/Ship-Real-AI.pdf library-build
```

```bash
npm run build:electron && node tools/import_library.cjs library-build
```

Open `library-build/review.html` to check every crop by eye. Running the import again skips images that are already in the library. Use **Placeholder** in the library to add labelled empty slots, then drop or pick an image to fill one.

## Development

```bash
npm install
```

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run dist
```

- `npm install` sets up the project (`.npmrc` enables `legacy-peer-deps` to work around an npm bug).
- `npm test` runs the unit tests: smart shapes, undo, storage, recovery, library and shortcuts.
- `npm run test:e2e` drives the real app. The first suite covers drawing, undo, snapping, eraser, text, paging, the library, the Stage window and restarts. The second covers diagrams, sticky arrows, code, math, handwriting, PDF import and presenting on both screens.
- `npm run test:handwriting` writes 200 handwriting cases as real pen strokes in 13 styles, with different sizes, slants, shaky hands, wavy baselines and two-line cases. It converts each one and writes `tests/handwriting/out/report.md`.
- `npm run dist` builds the universal `.dmg` into `release/`, including the small native helper (`native/helper.swift`) for handwriting and PDFs. Building it needs Xcode's command-line tools.

`docs/PLAN.md` has the full product plan and the roadmap.
