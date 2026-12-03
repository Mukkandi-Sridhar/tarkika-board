# Tarkika Board — A Teaching Whiteboard for AI Educators (Plan v2)

> App name: **Tarkika Board**. Logo: the official Tarkika logo (`brand/`, copied from tarkika.com's brand files; the **kik mark** is the app icon, as the brand book says).
> Status: PLAN ONLY — nothing is built yet. Every phase below ends with something you can actually use in class.
> Sections below v2 still say "ShipBoard" in places; read it as Tarkika Board. The book is **Ship Real AI**.

---

## Build status (3 Dec 2026, v0.6.0)

**v0.6.0:**
- **Typed words are final.** New writing never puts converted text back into ink or re-reads it. Writing that carries on a typed line is read together with that line's ink (for context), and only the new part is added: same place, same size, old words unchanged. Falls back to reading the new strokes alone.
- **Late i-dots and t-crosses** (small marks on words typed in the last 6 s) are taken in instead of left on top of the text.
- **No automatic shapes or lines at all.** Hold-to-snap and lift-to-snap are removed; the Smart shapes setting and rail button are gone. Ink always stays as drawn.
- **Polish:** instant tool tooltips with keys, a `?` shortcuts & pen-gestures sheet, an empty-board hint with the Tarkika mark, ringed dark swatches, smoother dock and tool motion, reduced-motion support.
- Tests: 83 unit (new `textjoin`), all four app suites, including "the words already typed keep their place, size and spelling".

**v0.5.3:** automatic shape snapping off by default.

**v0.5.2:**
- **"Text not visible":** a single corrupted pen position during a drag moved a shape −107 billion units. "See whole board" then centred the view at about −53 billion, where drawing loses precision. Guards added:
  - impossible pointer positions are ignored;
  - single drag or pan steps over 20,000 px are ignored;
  - the camera never goes beyond ±1e9 or to NaN;
  - the store refuses shapes beyond ±1e9;
  - boards are repaired on load and save: stranded groups move next to the rest of the board.
- Near-black ink or text on the dark board was invisible. Drawing now shows near-black as near-white on dark boards, and near-white as near-black on white boards.

## v0.5.1

**v0.5.1, from real use:**
- Hold-to-snap no longer fires on letters while writing. This was the cause of t-crossings becoming "+" lines, and of "ability" being read as "abity".
- Sentence-level re-reading: continuing next to words converted in the last 20 s (to the right, or on the next line) puts every piece of the sentence back into ink, and it is read again as a whole. Strokes already waiting to be read are no longer dropped.
- Converted text size: "Same as writing" (default), "Smaller" or "Small".
- Messages and the "Did you mean" bar no longer swallow pen strokes.
- Own double-tap detection for pens: two taps within 550 ms, ≤10 px movement per tap, within 28 px (16 px in pen mode, so a colon doesn't switch tools).
- Larger reading image for long sentences.
- Event trace (`board.traceLog`) for diagnosing auto-convert decisions.
- Research: Apple's stroke-based `PKStrokeRecognizer` (WWDC26) needs macOS 27, so it's not usable on these Macs (the Intel iMac stays on macOS 26). Apple Vision stays.

## v0.5.0

**v0.5, tuned on the teacher's real XP-Pen strokes** (fixtures in `tests/fixtures/real-pen-strokes.json`):

- **Typed text size and position.** The typed text and the handwriting are measured the same way: the middle of the ink, 8–92% down and 1–99% across, sampled evenly along the strokes. So tall loops and stray tails don't inflate the size. The text is centred on the writing and is never wider than it. 60-case size ratio: median 0.92.
  - Bug fixed: the text was placed about a line too high, because placement assumed font metrics that differ from how the canvas draws text.
- **Shapes.**
  - Circles that start with a curl, boxes that start with a tick, slanted (parallelogram) boxes, and boxes drawn in 2–3 strokes are now recognised. Recognition trims ends, tries the best four of up to eight corners, and joins strokes.
  - Shapes are decided after the writing pause, not on pen lift, so big letters (O, l, H) never become shapes. Straight lines are never automatic.
  - One- or two-character readings from big strokes are treated as drawings.
- **Words.** Ties go to the same-length word ("Transtormes" → "Transformer"), and classroom phrases were added ("good morning", "thank you", "attention mechanism"…).
- **Tool:** `tests/e2e/real-overlay.mjs` reads a copy of the real board and draws typed text over the handwriting, to judge size by eye.

## v0.4.0

**v0.4:**
- **Auto-convert, on by default.** Writing is read after a 1.1 s pause, and you stay in pen mode. Big separate shapes (90 px or more on screen) snap clean on pen lift. Safeguards:
  - small loops stay letters;
  - strokes drawn into the words being written stay part of them;
  - only strokes inside a recognised line are replaced (a circle around a word stays);
  - big strokes are not treated as letters;
  - one- or two-character readings need 0.6 confidence;
  - a failed read retries once.
- Toggle in the tool rail, Settings and `⇧K`.
- **Double-tap toggles Pen ↔ Select.** The tap dots are removed, a double-tap with the eraser erases nothing, and text, code and formula blocks still open for editing in Select.
- ⌘Z now skips steps that no longer change anything, and redo never brings them back.

**Tests:** 62 unit tests, plus 16 auto-convert / double-tap checks, on top of all earlier suites.

## v0.3.0

**v0.3: audit, reliability, speed and accuracy**

Fixed:
- **Ink stopped working for good** after a pen-up arrived with a different pointer id or was lost. Now any pen-up ends the stroke, a new press finishes a stale one, and lost capture or a window switch ends the stroke.
- **Ink was silently lost** when the system refused pointer capture.
- **The Stage window went blank** after a resize or full screen. It now re-fits at once and shows exactly the presenter's view, with black bars for any leftover space. It keeps the board's shape and is named "Tarkika Board — Stage" in meeting apps' window lists.
- **Audit fixes:**
  - A crash if the handwriting reader died while a request was being sent.
  - "Save on quit" handlers piling up.
  - A paint timer left running after a board closed.
  - Camera, microphone and other permission requests now refused.

Latency:
- Ink is painted straight from raw pen events, plus predicted points. It used to wait for the next screen frame.
- Less trailing (streamline 0.22).
- A finished stroke is painted on its own instead of redrawing the whole board.
- The Stage receives only new ink points.
- Measured in-app: 0.3 ms median, 0.8 ms worst case, from pen movement to painted ink. Before: about 8 ms average, up to 16 ms.

Handwriting:
- One recogniser process stays running: 0.7–0.8 s per conversion, was 2.1 s.
- Ink is cleaned before reading: smoothed, scaled to letter size, even line width and wide margins, with a 2× retry if nothing is read.
- The recogniser knows AI vocabulary, and the app corrects AI phrases using the macOS English word list (real words are never changed). "Did you mean" alternatives are offered after each conversion.
- 200-case test: 94% right, 3.0% character errors.

Pen dot and brand:
- A pen dot (pen colour and size, Tarkika ochre ring) replaces the system cursor.
- The audience sees an ochre pen dot, a faint kik-mark watermark and a branded connecting screen. The dot and watermark can be turned off.

Known limits: decorative script capitals ("LLM" read as "W77", "Q K V" as "2KU") and look-alike symbols (z / 3 / 8). Use the "Did you mean" buttons, or write those in print.

### v0.2.0

**v0.2 added:** handwriting → typed text (Apple Vision on this Mac, English; converts the words you just wrote or the selected ink; one undo step) · sticky arrows (arrow tool, plus pen lines between shapes) that follow their shapes · AI diagram kit (11 editable diagrams) · slides with names, notes and reordering · presenting with a presenter view (timer, next slide, notes) while the Stage window shows only the slide · PDF import (each page becomes a slide) · code blocks with syntax colours · LaTeX formulas (MathJax, offline). File format version 2; version-1 boards open unchanged. Recording was dropped from the plan, as you asked.

**v0.2 tests:** 52 unit tests, the 19-check suite, 15 more end-to-end checks (passed 6 runs in a row), and a test of the packaged app's native helper.

### v0.1.0

**Built and tested:** Electron app (universal `.dmg`, Intel + Apple Silicon) · pressure ink (perfect-freehand) with low-latency canvas · highlighter · stroke eraser (express-key hold = temporary) · laser with fading trail · spotlight · select / move / resize / duplicate / z-order / delete · text with 7 bundled fonts · hold-to-snap Smart Shapes (circle, ellipse, rectangle/square, triangle, diamond, line) + automatic mode · infinite canvas, trackpad pinch, ⌘-wheel zoom, pen side button = drag to scroll / click = radial quick menu, Space-hold pan, Notebook paging (N), "whole board ↔ back" (F) · 9 pen presets, palette, any-colour picker, size slider · unlimited undo/redo · images: paste, drag from Finder, copy to other apps, cut/copy/paste of shapes · Ship Real AI library: 83 cropped and labelled images (cover + 82 figures), search, chapter filter, labelled placeholders · Stage window for the audience (smooth camera follow, live ink, laser, spotlight; never shows the library) · crash-safe autosave, daily backups (30 days), automatic recovery from a damaged file · Settings: pen test, express-key guide, re-learnable shortcuts, smart shapes, board colour/background, presets, sharing guide · PNG export.

**Tests:** 39 unit tests + 19 end-to-end checks on the real app + a launch test of the packaged app.

**Not yet verified:** the real XP-Pen pen in the app (pressure, tilt, both side buttons). The automated tests use mouse input, so try Settings › Pen & tablet first. The Stage window hasn't been tested in a live Zoom/Meet call yet.

**Next (roadmap):** handwritten maths → LaTeX · text labels on arrows · grouping · tldraw `.tldr` import · version-history browser.

## v2 decisions (2 Dec 2026) — these override anything older below

### Your two Macs
| Mac | Chip | macOS | What it means |
|---|---|---|---|
| iMac | **Intel** (x86_64) | *still needed* | Current Electron (v44+) needs **macOS 13 Ventura or newer**. If the iMac is on macOS 12 or older, we pin an older Electron line for it. |
| MacBook Neo | **Apple A18 Pro** (arm64) | macOS Tahoe 26 | Native Apple Silicon build. |

→ One **Universal** app (Intel + Apple Silicon in one `.app`). Apple has said macOS Tahoe 26 is the last macOS for Intel Macs, so the iMac will freeze on its OS one day; the app will keep working there because we never force updates.

### Handwriting
English only for now. Other languages later without changing the file format.

### Ship Real AI image library
1. **Extraction** (when you give the manuscript — PDF / DOCX / folder): pull every embedded image at full resolution; for diagrams drawn as vectors in a PDF, render the page at high resolution and **crop to the figure** automatically; trim white borders.
2. **Labels**: read each figure's caption ("Figure 3.2 — …") and chapter heading → file name, title, chapter, tags. A review sheet lists every image with its label so you can fix any wrong one. Nothing is guessed silently.
3. **Placeholders** ("place" slots): empty labelled slots in the library — e.g. *Ch 4 · Attention heatmap (to add)* — you drop an image on the slot later and it fills in with the right label. You can add placeholders yourself anytime.
4. Library = a normal folder `Ship Real AI Library/` + `library.json` index, so it is readable even without the app.

### Keep the library private while screen-sharing
Research finding (important, honest): the usual trick — marking a window "hidden from capture" (`setContentProtection` / `NSWindow.sharingType = none`) — is **ignored by ScreenCaptureKit on macOS 15 and newer**, which modern Zoom, Google Meet and Teams use. So we do **not** rely on it alone. Design instead:
- **Stage window** — a clean, separate window that shows only the board (no toolbars, no library). In Meet/Zoom/Teams you **share this window**, not the whole screen. The library lives only in the control window, so it is *never* in the shared picture. This works with every meeting app.
- **Presenter (control) window** — your board + tools + library on your side.
- Extra layer: library window also gets capture-protection turned on (helps with older capture methods), and a one-key **Privacy hide** (express key or ⌥⌘L) that closes the library instantly.
- Setup guide in the app: "How to share only the Stage window" for Zoom, Meet, Teams.
- No "bypass" of anything is needed: it's your own book, used for your own teaching.

### 10-year reliability (no logouts, no surprises)
- **No account, no login, no internet needed, no server.** Nothing can log you out because there is nothing to log into.
- **Files are plain and open**: each board is a folder/zip of JSON + images, versioned schema with migrations; even if the app vanished, your images and text are readable.
- **Autosave** every change + crash-safe writes (write to temp file → fsync → rename) + **daily automatic backups** (last 30 days) + version history.
- **No auto-updates by default**. You update only when you choose; old versions keep working forever.
- **Dependencies pinned** and vendored (fonts bundled, no CDN, no web fonts).
- Test suite + file-format "golden files" from every version, so a new version must open every old board.
- iCloud Drive optional for syncing boards/library between iMac and MacBook (sync conflicts handled by keeping both copies).

### Look & feel
Follows the Tarkika brand book (updated 1 Dec 2026): Apple-neutral interface — white `#ffffff`, light grey `#f5f5f7`, black `#000000`/`#1d1d1f`; one action blue `#0071e3` (`#2997ff` on dark); ochre `#964734` only for the logo's i-dot. Board can still use any pen colour.

### Project location
`~/Projects/tarkika-board`

### Sources (v2 research)
- ScreenCaptureKit ignores window capture protection on macOS 15+: https://github.com/electron/electron/issues/48258 , https://github.com/tauri-apps/tauri/issues/14200
- MacBook Neo specs (A18 Pro): https://www.apple.com/macbook-neo/specs/ ; macOS Tahoe 26 guide: https://support.apple.com/en-au/guide/macbook-neo/apd6e208e1f7/mac
- Electron 44+ needs macOS 13: https://electronjs.org/docs/latest/breaking-changes

---

## 0. Why we are building this (the problems to kill)

| Pain today (tldraw office) | What ShipBoard does instead |
|---|---|
| Scrolling is clumsy with a pen | Pen side-button = hold-to-pan, one express key = "scroll page down", infinite vertical **Notebook mode**, minimap |
| Changing pen colour/size means travelling to a toolbar | **Radial menu at the pen tip** (one pen-button press), 1–9 quick presets, express keys cycle presets |
| Settings are buried | Every setting reachable in ≤ 2 clicks; tool presets saved; "Teaching profile" you load in one click |
| Messy hand drawings on screen | **Smart Ink**: rough circle → perfect circle, rough box → clean box, handwriting "hello" → typed *hello* in a nice font |
| Hunting for book images in Finder | **Shipreal AI Asset Library** built into the side panel: search, drag, drop |

---

## 1. Research summary

### 1.1 Your hardware: XP-Pen Deco Mini7 V2
- **8 programmable express keys**, battery-free stylus (P05D per retailers) with **2 side buttons** (you confirmed), **16,384 pressure levels** (V2; the old Deco mini7 had 8,192), **60° tilt**, 7 × 4.37" area, USB-C, supports macOS 10.12+.
- Research finding: on macOS, non-Wacom pens get pressure **only through the vendor driver** (a generic HID pen reaches apps with pressure = 0). So the XP-Pen driver must stay installed and permitted.
- The XP-Pen driver (PenTablet app on macOS) lets you map each express key / pen button to a **keystroke**, mouse click, or "pan/scroll".
- In the browser/web-tech world the pen arrives as **Pointer Events** with `pressure`, `tiltX/tiltY`, and the side button shows up as a button bit (right-click/barrel). We can read all of this.
- **Design decision:** ShipBoard will **not** depend on what the driver sends. It has a **"Tablet Setup Wizard"**: you press each express key / pen button once, the app *learns* it, and you choose what it does from a list. This also means any future tablet (Wacom, Huion, iPad Sidecar) just works.

**Proposed default mapping (all changeable):**

| Key | Action | Why |
|---|---|---|
| Express 1 | Pen (press again = next pen preset) | Most-used |
| Express 2 | Eraser (hold = temporary eraser, release = back to pen) | No eraser end on your pen |
| Express 3 | Undo | |
| Express 4 | Redo | |
| Express 5 | Hand / pan (hold) | Kills the scrolling pain |
| Express 6 | Scroll down one "page" (Notebook mode) / Next slide in Present mode | Fresh space instantly |
| Express 7 | Laser pointer toggle | Teaching |
| Express 8 | Zoom to fit ↔ back to where I was | Big-picture view |
| Pen button (lower) | Hold-to-pan (drag the canvas) | Natural scrolling with the pen |
| Pen button (upper) | Radial menu at pen tip (colour, size, tool, shape) | Change settings without leaving the spot |

Macs: the XP-Pen driver needs **Accessibility + Input Monitoring** permission; our setup wizard will check and tell you if it's missing.

### 1.2 What the industry has (feature survey)
Surveyed: tldraw, Excalidraw, Miro, Microsoft Whiteboard, OneNote, Apple Freeform/Notes, GoodNotes, Notability, Concepts, OpenBoard, Explain Everything, Xournal++, Zoom Whiteboard.

Features we take (and where it comes from):
- **Ink:** pressure-sensitive smooth strokes, highlighter, *vanishing ink*/laser (Excalidraw, Explain Everything), stroke stabiliser (Concepts), pen presets (GoodNotes).
- **Smart ink:** shape snapping by "hold at end of stroke" (Apple Notes/Freeform), ink-to-text (OneNote, GoodNotes), ink-to-math (OneNote).
- **Eraser modes:** stroke eraser, pixel/partial eraser, lasso eraser.
- **Navigation:** infinite canvas, pages/frames, minimap, zoom to selection, smooth inertial pan.
- **Objects:** shapes, arrows that stick to shapes (connectors), text, sticky notes, images, PDFs, code blocks, LaTeX math, tables, embeds.
- **Teaching:** presentation/frames mode, spotlight, laser, timer, reveal step-by-step, background grids (dot/line/graph/music), lock background objects, recording.
- **Organisation:** layers, grouping, lock, align/distribute, snapping guides.
- **Files:** autosave, version history, export PNG/SVG/PDF, import PDF/images.

### 1.3 Technology research — the key decisions

| Decision | Choice | Reason |
|---|---|---|
| App shell | **Electron** (Chromium) — *changed after research* | Tauri uses Apple's WebKit, and WebKit/Safari has a long record of reporting drawing-tablet pens as a **mouse with no real pressure**. Chromium reports pen pressure on macOS correctly. Pen feel is the #1 requirement, so we accept the bigger app (~150 MB). Electron builds a **Universal `.dmg`** (Intel + Apple Silicon) for both Macs. **Phase 0 starts with a 1-day "pen test spike"**: a tiny test app in both Electron and Tauri on *your* Deco mini7 that logs pressure, tilt, pointerType and both pen buttons — the numbers decide, not opinions. |
| UI | **React + TypeScript + Zustand** | Mature, testable |
| Canvas engine | **Our own engine**: Canvas2D for live ink + WebGL (PixiJS) for the scene, with a spatial index | Full control of latency & feel. tldraw SDK needs a commercial licence for production use; Excalidraw is MIT but hard to bend to pen-first teaching. We borrow *ideas*, not code. |
| Ink rendering | **perfect-freehand** (MIT) for pressure strokes + low-latency `desynchronized` canvas + coalesced & predicted pointer events | Pen feels "glued" to the nib |
| Shape recognition | Our own geometric recogniser (circle/ellipse fit, polygon corner detection, line/arrow, triangle, star, diamond) + `$P` recogniser for symbols | Fast, offline, deterministic, testable |
| Handwriting → text | Candidates tested head-to-head in Phase 5 on **your own handwriting samples**: (a) Apple Vision (on-device, free, via a small Swift helper), (b) a local stroke-based (online) recogniser model, (c) a local image model (TrOCR-class, ONNX). Winner = best accuracy on your samples. | Research: developers report Apple Vision handwriting results are **inconsistent** and changed between OS revisions (single letters often missed). So we measure, and keep "revert to ink" always available. |
| Math (later) | Handwriting → LaTeX via a local model (e.g. pix2tex-class ONNX), rendered with **KaTeX** | Teaching AI = lots of equations |
| Native helper | Small **Swift** helper (bundled) for Apple Vision, PDF rendering, clipboard images | Things Chromium can't do well alone |
| Storage | Documents: `.shipboard` file (zip of JSON + assets). Library index: **SQLite**. Assets kept in a normal folder you can see in Finder | Robust, portable, backup-friendly |
| Sync between Macs | Put the library/boards in **iCloud Drive** folder (simple), no server | Zero cost, works today |
| Tests | Vitest (unit), Playwright for Electron (end-to-end), image-snapshot tests (rendering), recogniser accuracy test sets, Swift helper tests | "All test cases passed" is enforced by CI |

---

### 1.4 What your current tldraw office screen shows (from your screenshot)
- Style panel (colours, opacity, fill, dash, S/M/L/XL) is pinned **top-right**, toolbar **bottom-centre**, zoom + minimap **bottom-left** → to change colour while writing, the pen travels across the whole tablet. **Fix:** radial menu at the pen tip + express keys.
- Only **4 sizes (S/M/L/XL)** and 12 colours, no saved pen presets. **Fix:** continuous size + 9 presets.
- Zoom was at **25 %** with content tiny in the minimap — finding your place is hard. **Fix:** frames/bookmarks list, "zoom to fit ↔ back" key, Notebook mode.
- Dark board looks good — keep a dark theme as a first-class option.

### 1.5 Other confirmed findings
- **OneNote "draw and hold"**: finish a stroke, hold the pen still, it snaps to a clean shape (ellipse, line, rectangle, square, triangle, rhombus, pentagon, hexagon, trapezoid). We copy this interaction: it is proven and never surprises you.
- OneNote also has **Ink to Math** — validates our Phase 7 equation idea.
- tldraw SDK 4.0 (Sept 2025): production needs a licence key; free hobby licence keeps a "made with tldraw" watermark, without a key the editor stops rendering. → building our own engine avoids that dependency.

### 1.6 Sources
- XP-Pen Deco mini7 V2: https://www.xp-pen.com/product/deco-mini7-v2.html , manual https://www.xp-pen.com/user-manual/deco-mini7-v2.html
- macOS pen pressure needs vendor driver: https://developer.apple.com/forums/thread/845787
- Safari/WebKit reports tablet pen as mouse: https://lists.w3.org/Archives/Public/public-pointer-events/2023JanMar/0071.html , https://bugs.webkit.org/show_bug.cgi?id=206216
- Apple Vision text recognition: https://developer.apple.com/documentation/vision/recognizing-text-in-images , handwriting issues https://developer.apple.com/forums/thread/707594
- OneNote ink gestures / ink to shape/math: https://support.microsoft.com/office/ink-gestures-in-onenote-3d364e10-5659-4d5d-bb40-db7676070971 , https://support.microsoft.com/topic/d865a2ea-9b2d-4738-afe7-157ce309721a
- tldraw licence: https://tldraw.dev/sdk-features/license-key , https://tldraw.dev/legal/tldraw-license

---

## 2. Product design

### 2.1 Design principles
1. **Pen-first.** Everything doable without the keyboard.
2. **Never more than one gesture away** from colour, size, tool.
3. **Calm UI.** Tools hide when you write (focus mode); the board is the star.
4. **60–120 fps always**, ink latency < 1 frame.
5. **Never lose work.** Autosave every change; crash recovery; history.

### 2.2 Screen layout
```
┌───────────────────────────────────────────────────────────────┐
│ ◀ Boards   Lesson 4: Transformers          ⏺ Rec  ▶ Present  ⚙ │  ← thin top bar (auto-hides)
├────┬──────────────────────────────────────────────────┬───────┤
│ ✏️ │                                                  │ 📚    │
│ 🖍 │                                                  │ Asset │
│ 🧽 │              INFINITE CANVAS                     │ Lib   │
│ ⬚  │                                                  │ (book │
│ T  │                                                  │ imgs) │
│ 🖼 │                                         ┌──────┐ │       │
│ 🔦 │                                         │minimap│ │       │
├────┴─────────────────────────────────────────┴──────┴─┴───────┤
│ ● ● ● ● ● ●   ━ ━━ ━━━    Pen A | Pen B | Highlighter   100%  │  ← quick bar: colours, sizes, presets, zoom
└───────────────────────────────────────────────────────────────┘
```
- **Radial menu** (pen upper button): 8 slices — 6 colours, size ring, tool ring. Release over a choice = selected.
- **Quick bar** at the bottom: pinned colours, 3 sizes, pen presets — always one tap.

### 2.3 Feature list (by module)

**A. Ink & drawing**
- Pens: Fountain (pressure), Ballpoint (uniform), Marker, Highlighter (behind text, translucent), Pencil (texture), Calligraphy (tilt-aware).
- Laser pointer (fades) + **Vanishing ink** (draw, it fades after 3 s — great for explaining).
- Stroke stabiliser (0–10) for neat lines.
- Pen presets: save colour+size+type; up to 9, keys 1–9 / express key cycles.
- Colour: curated palettes (Classroom, Dark-board, Colour-blind-safe), custom picker, eyedropper, recent colours.
- Size: slider with live preview + 3 favourite sizes.

**B. Eraser**
- Stroke eraser (deletes whole stroke), Precise eraser (cuts strokes), Lasso eraser, "Clear page" (with undo).
- Hold-express-key = temporary eraser.

**C. Smart Ink (your "format structurally" idea)**
- Mode switch: **Off / Hold-to-snap / Always**.
  - *Hold-to-snap*: draw a circle, keep the pen still ~400 ms → it becomes a perfect circle. (Apple-style; never surprises you.)
- Shapes recognised: line, arrow (single/double), circle, ellipse, rectangle/square, rounded box, triangle, diamond, star, polygon, check, cross, curly brace.
- Rough rectangle → aligned rectangle; near-square → square; near-horizontal line → straight horizontal.
- Arrows touching shapes become **connectors** (move the box, arrow follows) — perfect for neural-net diagrams.
- **Handwriting → text**: lasso your writing (or auto after a pause, setting) → typed text in the chosen font, same size & position. Original ink kept in undo history; "revert to ink" anytime.
- Scribble-to-delete: scribble over something to erase it (optional).
- (Phase 7) Handwritten equation → LaTeX math.

**D. Text & fonts**
- Text boxes, headings, bullet lists, sticky notes, callouts.
- **Bundled premium open-licence fonts** (work offline): Inter, Poppins, Manrope (clean); Caveat, Kalam, Patrick Hand, Shantell Sans (hand-feel); Playfair Display, Lora (elegant); JetBrains Mono (code); Noto Sans family (Indian languages if needed). Plus all fonts installed on your Mac.
- Style presets: Title / Heading / Body / Note / Code.

**E. Shapes, diagrams & AI-teaching blocks**
- Shape tools, connectors, align/distribute, smart guides, grid snap.
- **AI diagram kit** (drag-in, editable): neuron, layer stack, neural network (N inputs → hidden → outputs, auto-drawn), attention matrix grid, transformer block, encoder/decoder, embedding vector, token strip, CNN filter, loss curve, gradient-descent bowl, pipeline arrows, RAG flow, agent loop.
- Code block with syntax highlighting (Python first).
- Math block (LaTeX via KaTeX).
- Table block.

**F. Images (heavy focus)**
- Import: file picker, drag from Finder, **paste from clipboard (⌘V)** — screenshots, browser images, Preview.
- Cut / copy / paste / duplicate, also across boards and to other apps.
- Crop (non-destructive), rotate, flip, resize with aspect lock, rounded corners, border, shadow, opacity.
- Annotate on top; lock image so you can write over it without moving it.
- Image → background ("pin as page background").
- PDF import: each page becomes an image you can write on (your book chapters!).
- Large images auto-downscaled for speed, original kept.

**G. Shipreal AI Asset Library (new, yours)**
- Side panel with **collections**: e.g. *Shipreal AI › Ch 1 … Ch N*, *Diagrams*, *Icons*, *My Templates*.
- Bulk import a folder (keeps chapter folder structure as collections).
- Thumbnails, **search by name / tag / chapter**, favourites ⭐, recently used.
- Drag onto canvas, or click = insert at centre, or ⌘C in library → ⌘V on board.
- Save anything from the board **into** the library (a diagram you drew becomes reusable).
- Library lives in a normal folder (optionally in iCloud Drive) → same library on iMac & MacBook.

**H. Navigation (the scrolling fix)**
- Pan: pen lower button hold / express key hold / Space+drag / two-finger trackpad / scroll wheel.
- Zoom: pinch, ⌘+scroll, express key, zoom slider, "zoom to fit", "zoom to selection", 100% reset.
- Inertial smooth scrolling, tuned for pen.
- **Notebook mode**: board is a vertical roll of pages; one key = next clean page with smooth scroll.
- **Minimap** (corner, click to jump). **Overview mode** (bird's-eye of all frames).
- Bookmarks / frames list to jump to any part of the lesson.

**I. Teaching & presenting**
- **Frames = slides**. Present mode steps frame-to-frame (express key 6).
- Presenter view on a second display / projector: audience sees board; you see next frame + notes + timer.
- Laser, spotlight (dim everything except a circle), magnifier.
- **Step-by-step reveal**: hide objects and reveal them in order.
- Backgrounds: blank, dots, grid, lines, graph, dark chalkboard, green board.
- Class timer / stopwatch on screen.
- Lesson templates (lecture, whiteboard explanation, quiz, diagram walk-through).
- (Phase 7) **Screen + voice recording** of the board with optional webcam bubble → MP4 for YouTube/courses.

**J. Organisation & editing**
- Select (tap, lasso, box), multi-select, group/ungroup, lock, layers order, z-order.
- Unlimited undo/redo, **version history** (snapshots you can restore).
- Find (text on board), command palette (⌘K) for any action.

**K. Files**
- Home screen: boards grid with thumbnails, folders, search, recent.
- Autosave, crash recovery, `.shipboard` file format.
- Export: PNG, SVG, PDF (all frames as pages), copy as image.
- Import: images, PDF, tldraw `.tldr` files (bring your old work along), Excalidraw files.

**L. Settings (simple)**
- 5 tabs only: **Pen & Tablet**, **Smart Ink**, **Appearance**, **Library**, **Shortcuts**.
- Every setting has a "reset" and plain-English help text.

---

## 3. Architecture

```
┌─────────────────────── Electron app (.app, Universal) ──────────────────────┐
│  Web UI (React + TS)                                                         │
│   ├─ ui/            toolbar, radial menu, panels, settings                   │
│   ├─ input/         pointer pipeline (pen/mouse/touch), keymap, tablet learn │
│   ├─ engine/        scene graph, renderer (Canvas2D ink + WebGL scene),      │
│   │                 camera, spatial index (R-tree), hit-testing              │
│   ├─ ink/           stroke model, perfect-freehand, stabiliser               │
│   ├─ recognize/     shape recogniser, $P, handwriting client                 │
│   ├─ doc/           document model, commands (undo/redo), history, schema    │
│   ├─ library/       asset panel UI + client                                  │
│   └─ export/        PNG/SVG/PDF                                              │
│  Main process (Node/TS) + Swift helper                                        │
│   ├─ storage        .shipboard read/write, autosave, recovery                │
│   ├─ library        SQLite index, thumbnails, folder watcher                 │
│   ├─ vision         Apple Vision handwriting OCR bridge (Swift)              │
│   └─ clipboard      images in/out, PDF rasterisation                         │
└──────────────────────────────────────────────────────────────────────────────┘
```
Key rules: everything in the document changes through **commands** (so undo/redo/history/tests are free); the renderer never mutates the document; only the visible part of the board is drawn.

**Performance budgets (tested automatically):** ink latency ≤ 8 ms to draw, 60 fps (120 on ProMotion MacBook) with 10 000 strokes + 200 images, open a board < 1 s, app launch < 1.5 s.

---

## 4. Quality & testing plan
- **Unit tests**: geometry, recognisers, commands/undo, file format, keymap.
- **Recogniser accuracy suite**: a library of recorded real strokes (from *your* tablet) — circles, boxes, words; target ≥ 95 % correct shapes, 0 false conversions in "Hold-to-snap".
- **Rendering snapshot tests**: boards rendered to PNG and compared pixel-wise.
- **End-to-end (Playwright)**: simulated pen input — draw, erase, paste image, library drag, present mode.
- **File safety tests**: kill the app mid-save → reopen → nothing lost. Old-version files still open.
- **Performance tests** with the budgets above; fail the build if slower.
- **Manual checklist** on both your Macs with the Deco Mini7 before each release.

---

## 5. Roadmap (each phase = something usable)

| Phase | What you get | Rough size |
|---|---|---|
| **0. Foundation** | **Pen test spike on your tablet (decides the shell)**, project, Electron shell, engine skeleton, test setup, Universal `.dmg` build that installs on both Macs | small |
| **1. Ink MVP** | Infinite canvas, pressure pen, highlighter, eraser, pan/zoom (pen button + keys), colours/sizes, presets, radial menu, undo, autosave. **Usable for class.** | large |
| **2. Tablet** | Tablet Setup Wizard (learn 8 keys + 2 pen buttons), default mapping, Notebook mode, minimap | medium |
| **3. Objects & images** | Select/move/resize, text + fonts, shapes, connectors, images (import/paste/cut/copy/crop), PDF import, export | large |
| **4. Asset Library** | Shipreal AI library panel, folder import, search, tags, drag-drop, save-to-library, iCloud folder | medium |
| **5. Smart Ink** | Shape snapping, handwriting → text (Apple Vision), scribble-erase, test suite with your strokes | large |
| **6. Teaching** | Frames, Present mode, presenter view, laser/spotlight/vanishing ink, reveal steps, backgrounds, AI diagram kit, code & math blocks, templates | large |
| **7. Pro extras** | Recording with voice/webcam, ink→LaTeX, version history UI, tldraw/Excalidraw import, command palette | medium |

Suggested order lets you **switch away from tldraw after Phase 2**.

---

## 6. Install on your two Macs
- One **Universal `.dmg`** (runs natively on Intel and Apple Silicon), macOS 12 Monterey or newer.
- First open: right-click → Open (it's your own app, not from the App Store). Optional later: Apple Developer ID signing ($99/yr) to remove that warning and enable auto-update.
- Boards + library in an iCloud Drive folder → same content on both Macs.

---

## 7. Decisions I need from you
1. **iMac chip & macOS**: Intel or Apple Silicon? Which macOS version on each Mac? (Apple menu → About This Mac.)
2. **Handwriting language(s)**: English only, or also Telugu/Hindi/others?
3. **Smart Ink default**: "Hold-to-snap" (recommended, no surprises) or "Always auto-convert"?
4. **Book images**: where are they now (one folder? by chapter?) and roughly how many?
5. **App name**: keep "ShipBoard" or another?
6. **Where should the project live** on your Mac (e.g. `~/Projects/shipboard`)?

## 8. Honest notes
- A truly "industry-level" app is many months of work. The plan is phased so you get a **useful app early** (Phase 1–2) and it grows weekly.
- Handwriting recognition will be very good for neat English writing; messy or mixed-language writing will need the "revert to ink" button.
- Nothing will be connected to the internet; everything runs on your Mac.
