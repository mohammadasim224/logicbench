# LogicBench

A digital-logic playground for students: drag gates onto a canvas, wire them up, flip switches and watch the signals flow. It includes example circuits, 14 star-rated challenges, automatic truth tables, and light, dark and auto themes.

**Free Build:** click **🧪 Free Build** for a blank canvas with every part unlocked, and build whatever you like. Challenges are optional. If you're in a challenge, **🧪 Build freely** keeps your circuit and unlocks all parts. On the welcome screen you can tick *Skip this screen* to always start in Free Build.

**Make your own chips:** build a circuit, then click **🧩 Make Chip** (or press Ctrl+Shift+K) to turn it into one reusable part. The circuit's switches become the chip's input pins and its light bulbs become the output pins, named after them. Your chips appear under **My Chips** at the bottom of the parts list. Drag in as many copies as you like, and put chips inside other chips: a full adder made from two half adders, for example.
- Select some parts first to make a chip from just those parts.
- Right-click a chip and choose **Look inside** to change it. **💾 Save chip** then updates every copy.
- Chips are remembered on your computer and saved inside your `.lgc` files, so a circuit opened elsewhere brings its chips with it.
- Chips are locked in challenges that only allow certain gates, and a chip counts as all the gates inside it.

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
