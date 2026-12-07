<div align="center">

<img src="brand/kik-mark.svg" alt="Tarkika Board logo" height="64" />

# Tarkika Board: the free, open-source whiteboard for teaching with a pen

**Write with a pen tablet, and your handwriting turns into clean typed text. Share a clean Stage window in Zoom, Google Meet or Microsoft Teams while your notes stay private.**
Offline. No account, no cloud, no subscription. For Mac and Windows.

[**Download for Mac**](https://github.com/Mukkandi-Sridhar/tarkika-board/releases/latest) · [**Download for Windows**](https://github.com/Mukkandi-Sridhar/tarkika-board/releases/latest) · [Website and guides](https://mukkandi-sridhar.github.io/tarkika-board/) · [Report a bug](https://github.com/Mukkandi-Sridhar/tarkika-board/issues/new/choose)

[![Latest release](https://img.shields.io/github/v/release/Mukkandi-Sridhar/tarkika-board?label=download)](https://github.com/Mukkandi-Sridhar/tarkika-board/releases/latest)
[![Platforms: macOS and Windows](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-informational)](https://github.com/Mukkandi-Sridhar/tarkika-board/releases/latest)
[![CI](https://github.com/Mukkandi-Sridhar/tarkika-board/actions/workflows/ci.yml/badge.svg)](https://github.com/Mukkandi-Sridhar/tarkika-board/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Mukkandi-Sridhar/tarkika-board?style=social)](https://github.com/Mukkandi-Sridhar/tarkika-board/stargazers)

<img src="docs/images/board.png" alt="Tarkika Board digital whiteboard: a typed title with a hand-drawn underline, a RAG pipeline diagram, an attention formula circled in pen, a Python code block, and the ready-made AI diagrams panel" width="900" />

</div>

**Tarkika Board** is a digital whiteboard app for teachers, tutors, lecturers and anyone who explains things with a pen: online classes, recorded lessons, tutoring and talks. It's built for graphics tablets such as **XP-Pen, Wacom and Huion**: ink appears the instant the pen moves, handwriting becomes typed text by itself, and the audience only ever sees the board.

If Tarkika Board helps you teach, please **star the repo**. It's how other teachers find it.

## Why

Most whiteboard apps are built for sticky-note meetings, not for a teacher holding a pen for two hours. Tarkika Board is built around that teacher:

- **The pen comes first.** Ink is drawn the instant the pen moves, with real pressure. Graphics-tablet side buttons scroll the board, and every express key can be mapped.
- **Handwriting becomes text, quietly.** Pause, and what you wrote turns into typed text at the same size, in the same place. Words that are already typed never change when you carry on writing.
- **Your audience sees only the board.** The Stage window mirrors your board for screen sharing. Your library, notes and tools stay on your side.
- **It's yours, forever.** Boards are plain JSON files in your Documents folder, saved crash-safely with daily backups. There's no login and no server to shut down.

## Features

| | |
| --- | --- |
| ✍️ **Handwriting → typed text** | Automatic after a short pause, or on demand with `K`. On-device and English only. It knows AI and computer science vocabulary. "Did you mean" offers other readings, and undo brings the ink back. |
| 🖊️ **Pen-first ink** | Pressure, highlighter, eraser (hold a key to erase only while it's held), laser pointer with a fading trail, spotlight, and 9 pen presets. Ink stays exactly as you draw it: nothing snaps by itself. |
| 🖥️ **Stage window** | Share this window instead of your screen. It mirrors your view at the same shape, with live ink, laser and pen position. |
| 🧩 **Ready-made AI diagrams** | Neuron, neural network, transformer block, attention matrix, encoder–decoder, RAG, agent loop, tokens, embeddings, training loop and loss curve. Every part stays editable. |
| ➡️ **Sticky arrows** | Arrows attached to shapes follow them when you move the shapes. |
| 🎞️ **Slides and presenting** | Turn any area into a slide. Present with a timer, notes and the next slide on your screen; your audience sees only the slide. |
| 📄 **PDF import** | Every page becomes a slide you can write on. |
| 💻 **Code and math** | Syntax-coloured code blocks, plus LaTeX formulas typeset offline (MathJax). |
| 🖼️ **Images and your own library** | Paste, drag and drop, cut and copy. A searchable library of your own figures, with labelled placeholders, that the audience never sees. |
| ⌨️ **Made for tablets** | Built for XP-Pen, Wacom and Huion tablets, though only the XP-Pen Deco mini7 V2 has been tried with a real pen so far. Every shortcut can be re-learned by pressing the express key, and `?` shows them all. |
| 💾 **Never lose work** | Atomic saves, daily backups for 30 days, and automatic recovery from a damaged file. Boards are plain JSON. |

## Download

Get the latest version from [**Releases**](https://github.com/Mukkandi-Sridhar/tarkika-board/releases/latest).

| | Mac (Intel and Apple Silicon, macOS 13+) | Windows 10 / 11 (x64 and ARM) |
| --- | --- | --- |
| Pen ink, Stage, slides, diagrams, code, math, images | ✅ | ✅ |
| Handwriting → typed text | ✅ (Apple's on-device recogniser) | ✅ from v0.8.0 (Windows' own ink recogniser, reading your pen strokes; needs the English handwriting feature, which Windows usually has: *Settings › Time & language › Language › English › Handwriting*) |
| PDF import | ✅ | 🚧 planned ([help wanted](CONTRIBUTING.md#good-first-contributions)) |

The Windows build is new. It is built and tested automatically on Windows (including handwriting → text from known pen strokes), but nobody has used it with a real pen yet. Please [tell us how it goes](https://github.com/Mukkandi-Sridhar/tarkika-board/issues/new/choose).

**First launch on Mac:** the app isn't from the App Store, so macOS asks first. Open **System Settings › Privacy & Security**, scroll down and click **Open Anyway**. You only do this once.

**First launch on Windows:** if SmartScreen appears, click **More info › Run anyway**.

## Teaching in a meeting

1. Click **Open Stage**.
2. In Zoom, Meet or Teams, choose **Share › Window › "Tarkika Board — Stage"**. Don't share the whole screen.
3. Teach on your own window. The audience sees your board, ink, laser and pen position, and never your library, notes or tools.

## Pen tablet setup (example: XP-Pen Deco mini7 V2)

Set the express keys in your tablet's driver to these keystrokes:

| Key | Keystroke | Does |
| --- | --- | --- |
| K1 | `P` | Pen (press again for the next pen preset) |
| K2 | `E` | Eraser (hold = erase only while held) |
| K3 | `⌘Z` / `Ctrl+Z` | Undo |
| K4 | `⇧⌘Z` / `Ctrl+Shift+Z` | Redo |
| K5 | `Space` | Hold and drag the pen to scroll |
| K6 | `N` | A clean page below; the next slide when presenting |
| K7 | `L` | Laser pointer |
| K8 | `K` | Turn what you just wrote into typed text |
| Pen button | Right or middle click | Drag to scroll; click for the quick menu |

Every shortcut can be changed in **Settings › Shortcuts**: click Change, then press the key. **Settings › Pen & tablet** has a live pressure and tilt test.

## Where your work lives

`Documents/Tarkika Board/`
- `Boards/`: one plain JSON file per board.
- `Assets/`: the images used on boards, stored once each.
- `Library/`: your image library.
- `Backups/`: daily copies, kept for 30 days.

## Questions

### Is Tarkika Board free?
Yes. It's free and open source under the [MIT license](LICENSE), with no account, no subscription and no paid tier.

### Does it work offline?
Yes, completely. Handwriting recognition runs on your own computer (Apple's recogniser on Mac, Windows' own ink recogniser on Windows), and nothing is uploaded anywhere.

### Which pen tablets work?
Any graphics tablet or pen display that works as a pen in macOS or Windows, such as XP-Pen, Wacom and Huion. Map the tablet's express keys to the shortcuts above. So far it has been tried with a real XP-Pen Deco mini7 V2; reports for other tablets are welcome.

### Can I use it with Zoom, Google Meet or Microsoft Teams?
Yes. Click **Open Stage** and share the "Tarkika Board — Stage" window instead of your screen. Your students see the board, your ink, the laser pointer and your pen position, but never your notes, library or tools. See [Teaching in a meeting](#teaching-in-a-meeting).

### Does it turn handwriting into text?
Yes, in English, on Mac and Windows. After a short pause your writing becomes typed text in the same place and at the same size. Press `K` to convert on demand, pick another reading from "Did you mean", or undo to get the ink back.

### How is it different from Miro, Microsoft Whiteboard, OneNote or Excalidraw?
Those are good tools for collaborating and taking notes, and most of them are online and need an account. Tarkika Board is a desktop app for one person teaching: it's offline, it puts the pen first, it converts handwriting live while you teach, and it gives you a separate Stage window so your audience never sees your private notes.

### Is it good for teaching maths, coding or AI?
Yes. It has LaTeX math typeset offline, syntax-coloured code blocks, and ready-made, editable diagrams for neural networks, transformers, attention, RAG, agents, embeddings and training loops.

### Does it run on Linux, iPad or Android?
Not yet. A Linux build is on the [roadmap](#roadmap), and help is welcome.

## Build from source

```bash
git clone https://github.com/Mukkandi-Sridhar/tarkika-board.git
```

```bash
cd tarkika-board && npm install
```

```bash
npm start
```

| Command | Does |
| --- | --- |
| `npm test` | Unit tests: ink recognition, undo, storage and recovery, shortcuts, text joining |
| `node tests/e2e/launch.mjs` | Opens the real app, draws, undoes, saves and reopens (Mac and Windows) |
| `node tests/e2e/handwriting.mjs` | Writes known words with pen strokes and checks they become text, by hand and by auto-convert (Mac and Windows) |
| `npm run test:e2e` | The full app suites: auto-convert, Stage, slides, diagrams, robustness, latency (macOS) |
| `npm run test:handwriting` | 200 handwriting cases in 13 styles, with a report (macOS) |
| `npm run dist:mac` / `npm run dist:win` | Build the installers into `release/` |

The build also compiles a small native helper (`native/`) that reads handwriting. On a Mac it is Swift (Apple Vision, and PDFKit for PDFs) and needs the Xcode command-line tools. On Windows it is C# (`native/windows/`, the Windows ink recogniser) and needs the [.NET 8 SDK](https://dotnet.microsoft.com/download); without it the app still builds, with handwriting reading off.

## Roadmap

- PDF import on Windows and Linux
- Linux build
- More languages for handwriting and the interface
- Recording a lesson as video

Ideas are welcome: [open an issue](https://github.com/Mukkandi-Sridhar/tarkika-board/issues/new/choose).

## Contributing

Pull requests are welcome, and issues labelled [good first issue](https://github.com/Mukkandi-Sridhar/tarkika-board/labels/good%20first%20issue) are a good place to start. [CONTRIBUTING.md](CONTRIBUTING.md) covers how the code is laid out, the house rules (never lose a teacher's work, never slow the pen) and good first tasks.

## License

The code is [MIT](LICENSE). The Tarkika name and logo are not covered by that license; see [TRADEMARKS.md](TRADEMARKS.md).
