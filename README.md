# LogicBench

A digital-logic playground for students: drag gates onto a canvas, wire them up, flip switches and watch the signals flow. It includes example circuits, 14 star-rated challenges, automatic truth tables, and light, dark and auto themes.

**Free Build:** click **🧪 Free Build** for a blank canvas with every part unlocked, and build whatever you like. Challenges are optional. If you're in a challenge, **🧪 Build freely** keeps your circuit and unlocks all parts. On the welcome screen you can tick *Skip this screen* to always start in Free Build.

## Use it — no installing needed

### ▶️ [Open LogicBench in your browser](https://mohammadasim224.github.io/logicbench/)
Runs straight away in Chrome, Edge, Firefox or Safari, with nothing to download. **Save** downloads your circuit as a `.lgc` file, and **Open** loads one back.

### Or download the app (no install)

| Computer | Download | How to run |
|---|---|---|
| **Windows** | [⬇️ LogicBench-portable.exe](https://github.com/mohammadasim224/logicbench/releases/latest/download/LogicBench-portable.exe) | Double-click it. If you see "Windows protected your PC", click **More info → Run anyway**. |
| **Mac** | [⬇️ LogicBench-mac.zip](https://github.com/mohammadasim224/logicbench/releases/latest/download/LogicBench-mac.zip) | Double-click the zip, then **right-click LogicBench → Open** the first time. |

These links always give the newest version.

<details>
<summary>Other downloads (installer, Mac disk image, checksums)</summary>

- Windows installer, which adds a Start-menu shortcut and opens `.lgc` files: [LogicBench-Setup.exe](https://github.com/mohammadasim224/logicbench/releases/latest/download/LogicBench-Setup.exe)
- Mac disk image: [LogicBench-mac.dmg](https://github.com/mohammadasim224/logicbench/releases/latest/download/LogicBench-mac.dmg)
- All releases and SHA-256 checksums: https://github.com/mohammadasim224/logicbench/releases
</details>

## Development

A desktop logic-circuit simulator built with Electron.

## Run

```
npm install
npm start
```

Run the simulation tests with `npm test`.

## Build for Windows

```
npm run dist:win
```

This produces, in `dist/`:

- `LogicBench Setup 1.0.0.exe` — installer (choose install folder, Start-menu shortcut, `.lgc` file association)
- `LogicBench-1.0.0-portable.exe` — single-file portable app, no install needed

It builds on Windows, macOS (including Apple Silicon — the config pins electron-builder's NSIS 3.12 toolset) or Linux. The exe is unsigned, so Windows SmartScreen will warn on first run (More info → Run anyway).

## File format

Circuits are saved as `.lgc` files, which are plain UTF-8 JSON. `.json` files
can also be opened. Double-clicking a `.lgc` file on Windows (after install)
opens it in LogicBench.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| New / Open / Save / Save As | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S |
| Export as PNG | Ctrl+E |
| Undo / Redo | Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) |
| Cut / Copy / Paste | Ctrl+X / Ctrl+C / Ctrl+V |
| Duplicate | Ctrl+D |
| Delete | Delete |
| Select All | Ctrl+A |
| Zoom In / Out / Reset | Ctrl+= / Ctrl+- / Ctrl+0 |
| Fit to Window | Ctrl+1 |
| Toggle Grid | Ctrl+G |
| Pause/Resume Clocks | F5 |
| Reset Simulation | Shift+F5 |
| Keyboard Shortcuts help | F1 |

On macOS use Cmd in place of Ctrl.
