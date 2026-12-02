/* LogicBench — editor UI (canvas editor, interaction, undo, files). */
(function () {
  'use strict';

  const LD = window.LogicDefs;
  const { DEFS, CATEGORIES, GRID, sizeOf, pinsOf, drawComponent } = LD;
  const COLORS = LD.COLORS || { on: '#16a34a', off: '#94a3b8', accent: '#2563eb' };
  const sim = window.LogicSim.create(LD);
  const api = window.api || browserApi();
  const isElectron = !!window.api;

  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);

  // ---------- state ----------
  let circuit = { components: [], wires: [] };
  let byId = new Map();
  let idCounter = 1;
  let filePath = null;
  let dirty = false;
  const view = { x: 60, y: 60, zoom: 1 };
  let selection = new Set();
  let showGrid = true;
  let running = true;
  let undoStack = [];
  let redoStack = [];
  let clipboard = null;
  let pasteCount = 0;
  let drag = null;
  let hoverPin = null;
  let spaceDown = false;
  let needsRender = true;
  let addOffset = 0;
  const mouse = { sx: 0, sy: 0, wx: 0, wy: 0 };
  let docName = null;          // name shown for unsaved docs (e.g. an example title)
  let challenge = null;        // active challenge object
  let animTime = 0;            // ms, drives wire flow animation
  let animating = false;
  const spawnAt = new Map();   // comp id -> time placed (pop-in animation)
  const prevBulb = new Map();  // bulb id -> last lit state (sparkles)
  const CAT_COLORS = { Inputs: '#4ade80', Outputs: '#fbbf24', Gates: '#60a5fa', 'Flip-Flops': '#2dd4bf', Other: '#a78bfa', Chips: '#ec4899' };
  const CAT_EMOJI = { Inputs: '🎛️', Outputs: '💡', Gates: '🔀', 'Flip-Flops': '🧠', Other: '🏷️', Chips: '🧩' };
  let editingChipId = null;    // set while "looking inside" a chip to change it
  const prefs = loadPrefs();
  let themeMode = ['light', 'dark', 'auto'].includes(prefs.theme) ? prefs.theme : 'dark'; // user's choice
  let theme = 'dark'; // effective theme actually shown
  const systemDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  let soundOn = prefs.sound !== false;
  let progress = prefs.progress || {}; // challengeId -> best stars
  let skipWelcome = !!prefs.skipWelcome; // start straight in Free Build

  const snap = (v) => Math.round(v / GRID) * GRID;
  const newId = (prefix) => prefix + (idCounter++);
  const fileName = () => (filePath ? filePath.split(/[\\/]/).pop() : (docName ? docName.replace(/[\\/:*?"<>|]/g, '') + '.lgc' : 'Untitled.lgc'));
  const isTextTarget = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

  function reindex() {
    byId = new Map(circuit.components.map((c) => [c.id, c]));
    needsRender = true;
  }

  // ---------- geometry ----------
  function screenToWorld(sx, sy) {
    return { x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
  }
  // Rotation: comp.rot = quarter turns clockwise (0..3).
  const rotOf = (c) => ((c.rot | 0) % 4 + 4) % 4;
  function rsize(c) {
    const s = sizeOf(c);
    return rotOf(c) % 2 ? { w: s.h, h: s.w, uw: s.w, uh: s.h } : { w: s.w, h: s.h, uw: s.w, uh: s.h };
  }
  // map an unrotated local point to rotated local coords (origin = rotated box top-left)
  function rotPt(c, x, y) {
    const s = sizeOf(c);
    switch (rotOf(c)) {
      case 1: return { x: s.h - y, y: x };
      case 2: return { x: s.w - x, y: s.h - y };
      case 3: return { x: y, y: s.w - x };
      default: return { x, y };
    }
  }
  function rotDir(c, dx, dy) {
    switch (rotOf(c)) {
      case 1: return { x: -dy, y: dx };
      case 2: return { x: -dx, y: -dy };
      case 3: return { x: dy, y: -dx };
      default: return { x: dx, y: dy };
    }
  }
  function applyRot(g, c) {
    const s = sizeOf(c);
    switch (rotOf(c)) {
      case 1: g.translate(s.h, 0); g.rotate(Math.PI / 2); break;
      case 2: g.translate(s.w, s.h); g.rotate(Math.PI); break;
      case 3: g.translate(0, s.w); g.rotate(-Math.PI / 2); break;
    }
  }
  // world position + facing direction of a pin (direction points away from the body)
  function pinPos(comp, io, p) {
    const pins = pinsOf(comp)[io === 'in' ? 'inputs' : 'outputs'];
    const pin = pins[p];
    if (!pin) return null;
    const q = rotPt(comp, pin.x, pin.y);
    const d = rotDir(comp, io === 'in' ? -1 : 1, 0);
    return { x: comp.x + q.x, y: comp.y + q.y, dx: d.x, dy: d.y };
  }
  function wireEnds(w) {
    const a = byId.get(w.from.c), b = byId.get(w.to.c);
    if (!a || !b) return null;
    const p1 = pinPos(a, 'out', w.from.p), p2 = pinPos(b, 'in', w.to.p);
    if (!p1 || !p2) return null;
    return [p1, p2];
  }
  // p1 = output pin, p2 = input pin; each may carry a facing direction (dx,dy)
  function bezierPts(p1, p2) {
    const d1 = p1.dx != null ? p1 : { dx: 1, dy: 0 };
    const d2 = p2.dx != null ? p2 : { dx: -1, dy: 0 };
    const horiz = d1.dy === 0 && d2.dy === 0 && d1.dx === 1 && d2.dx === -1;
    const k = horiz ? Math.max(30, Math.abs(p2.x - p1.x) / 2) : Math.max(30, Math.min(160, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.45));
    return [p1, { x: p1.x + d1.dx * k, y: p1.y + d1.dy * k }, { x: p2.x + d2.dx * k, y: p2.y + d2.dy * k }, p2];
  }
  function bezierAt(pts, t) {
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * pts[0].x + b * pts[1].x + c * pts[2].x + d * pts[3].x, y: a * pts[0].y + b * pts[1].y + c * pts[2].y + d * pts[3].y };
  }
  function distToSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  function bbox(comp) {
    const s = rsize(comp);
    return { x: comp.x, y: comp.y, w: s.w, h: s.h };
  }

  // ---------- hit testing ----------
  function pinAt(wx, wy) {
    const r = Math.max(7, 6 / view.zoom);
    let best = null, bestD = r;
    for (let i = circuit.components.length - 1; i >= 0; i--) {
      const c = circuit.components[i];
      const pins = pinsOf(c);
      for (const io of ['in', 'out']) {
        const list = io === 'in' ? pins.inputs : pins.outputs;
        for (let p = 0; p < list.length; p++) {
          const q = pinPos(c, io, p);
          const d = Math.hypot(q.x - wx, q.y - wy);
          if (d <= bestD) { bestD = d; best = { c: c.id, p, io, x: q.x, y: q.y, dx: q.dx, dy: q.dy }; }
        }
      }
    }
    return best;
  }
  function compAt(wx, wy) {
    for (let i = circuit.components.length - 1; i >= 0; i--) {
      const c = circuit.components[i];
      const b = bbox(c);
      if (wx >= b.x - 2 && wx <= b.x + b.w + 2 && wy >= b.y - 2 && wy <= b.y + b.h + 2) return c;
    }
    return null;
  }
  function wireAt(wx, wy) {
    const tol = Math.max(5, 6 / view.zoom);
    const pt = { x: wx, y: wy };
    for (let i = circuit.wires.length - 1; i >= 0; i--) {
      const w = circuit.wires[i];
      const e = wireEnds(w);
      if (!e) continue;
      const pts = bezierPts(e[0], e[1]);
      let prev = pts[0];
      for (let k = 1; k <= 24; k++) {
        const cur = bezierAt(pts, k / 24);
        if (distToSeg(pt, prev, cur) <= tol) return w;
        prev = cur;
      }
    }
    return null;
  }
  function wireToInput(cid, p) {
    return circuit.wires.find((w) => w.to.c === cid && w.to.p === p) || null;
  }

  // ---------- history / dirty ----------
  function snapshot() {
    return JSON.stringify({ components: circuit.components, wires: circuit.wires });
  }
  function checkpoint() {
    undoStack.push(snapshot());
    if (undoStack.length > 300) undoStack.shift();
    redoStack = [];
  }
  function restore(s) {
    const data = JSON.parse(s);
    circuit.components = data.components;
    circuit.wires = data.wires;
    reindex();
    selection = new Set([...selection].filter((id) => byId.has(id) || circuit.wires.some((w) => w.id === id)));
    markDirty();
    refreshProps();
  }
  function markDirty() {
    if (!dirty) { dirty = true; api.setDirty(true); }
    updateTitle();
    needsRender = true;
  }
  function setClean() {
    dirty = false;
    api.setDirty(false);
    updateTitle();
  }
  function mutate(fn) {
    checkpoint();
    fn();
    pruneWires();
    reindex();
    markDirty();
    refreshProps();
  }
  function pruneWires() {
    const ids = new Set(circuit.components.map((c) => c.id));
    const seenInputs = new Set();
    circuit.wires = circuit.wires.filter((w) => {
      if (!ids.has(w.from.c) || !ids.has(w.to.c)) return false;
      const a = byIdLive(w.from.c), b = byIdLive(w.to.c);
      if (w.from.p >= pinsOf(a).outputs.length || w.to.p >= pinsOf(b).inputs.length) return false;
      const key = w.to.c + ':' + w.to.p;
      if (seenInputs.has(key)) return false;
      seenInputs.add(key);
      return true;
    });
  }
  function byIdLive(id) {
    return circuit.components.find((c) => c.id === id);
  }
  function updateTitle() {
    const name = fileName();
    document.title = (dirty ? '• ' : '') + name + ' — LogicBench';
    $('statusFile').textContent = (filePath || name) + (dirty ? '  (unsaved changes)' : '');
  }

  // ---------- serialization ----------
  function serialize() {
    return JSON.stringify({
      format: 'logicbench',
      version: 1,
      savedAt: new Date().toISOString(),
      view: { x: view.x, y: view.y, zoom: view.zoom },
      challenge: challenge ? challenge.id : undefined,
      components: circuit.components,
      wires: circuit.wires,
      chips: usedChipDefs(circuit),
    }, null, 2);
  }
  function loadText(text, path) {
    let data;
    try { data = JSON.parse(text); } catch (e) { toast('Could not open file: not valid JSON', true); return false; }
    return loadData(data, path, {});
  }
  function loadData(data, path, opts) {
    if (!data || !Array.isArray(data.components) || !Array.isArray(data.wires)) {
      toast('Could not open file: not a LogicBench circuit', true);
      return false;
    }
    const addedChips = mergeChips(data.chips);
    const unknown = data.components.filter((c) => !DEFS[c.type]);
    const comps = data.components.filter((c) => DEFS[c.type]).map((c) => ({
      id: String(c.id), type: c.type, x: Number(c.x) || 0, y: Number(c.y) || 0, rot: ((c.rot | 0) % 4 + 4) % 4,
      props: Object.assign({}, DEFS[c.type].defaults || {}, c.props || {}),
    }));
    circuit = { components: comps, wires: data.wires.map((w) => ({ id: String(w.id), from: { c: String(w.from.c), p: w.from.p | 0 }, to: { c: String(w.to.c), p: w.to.p | 0 } })) };
    pruneWires();
    let maxN = 0;
    for (const o of [...circuit.components, ...circuit.wires]) {
      const n = parseInt(String(o.id).replace(/\D/g, ''), 10);
      if (n > maxN) maxN = n;
    }
    idCounter = maxN + 1;
    reindex();
    sim.reset();
    undoStack = []; redoStack = [];
    selection.clear();
    filePath = path || null;
    docName = opts.name || null;
    const ch = opts.challenge || (data.challenge && window.LogicChallenges && window.LogicChallenges.list.find((x) => x.id === data.challenge));
    setChallenge(ch || null);
    setEditingChip(opts.editChip || null);
    prevBulb.clear();
    setClean();
    closeDialog('welcomeDialog');
    if (!opts.fit && data.view && typeof data.view.zoom === 'number') {
      view.x = data.view.x; view.y = data.view.y; view.zoom = data.view.zoom;
      updateZoomLabel();
    } else {
      fitView();
    }
    refreshProps();
    if (unknown.length) toast(`Skipped ${unknown.length} unknown component(s)`, true);
    else if (addedChips) toast(`Opened ${opts.name || fileName()} · added ${addedChips} chip${addedChips === 1 ? '' : 's'} to My Chips`);
    else if (!opts.quiet) toast('Opened ' + (opts.name || fileName()));
    return true;
  }

  // ---------- file commands ----------
  async function confirmIfDirty() {
    if (!dirty) return true;
    const r = await api.confirmDiscard(fileName());
    if (r === 'cancel') return false;
    if (r === 'save') return await save();
    return true;
  }
  async function cmdNew() {
    if (!(await confirmIfDirty())) return false;
    circuit = { components: [], wires: [] };
    idCounter = 1;
    reindex(); sim.reset();
    undoStack = []; redoStack = []; selection.clear();
    filePath = null; docName = null;
    setChallenge(null);
    setEditingChip(null);
    view.x = 60; view.y = 60; view.zoom = 1; updateZoomLabel();
    setClean(); refreshProps();
    return true;
  }
  async function cmdOpen() {
    if (!(await confirmIfDirty())) return;
    try {
      const res = await api.openFile();
      if (res) loadText(res.content, res.path);
    } catch (e) { toast('Open failed: ' + e.message, true); }
  }
  async function save() {
    try {
      const p = await api.saveFile(filePath, serialize(), fileName());
      if (!p) return false;
      filePath = p === true ? filePath : p;
      setClean();
      toast(isElectron ? 'Saved ' + fileName() : '⬇️ Downloaded ' + fileName() + ' — check your Downloads folder');
      return true;
    } catch (e) { toast('Save failed: ' + e.message, true); return false; }
  }
  async function saveAs() {
    try {
      const p = await api.saveFileAs(serialize(), fileName());
      if (!p) return false;
      filePath = p === true ? filePath : p;
      setClean();
      toast(isElectron ? 'Saved ' + fileName() : '⬇️ Downloaded ' + fileName() + ' — check your Downloads folder');
      return true;
    } catch (e) { toast('Save failed: ' + e.message, true); return false; }
  }
  async function exportPng() {
    const url = renderToPng();
    if (!url) { toast('Nothing to export', true); return; }
    try {
      const p = await api.exportPng(url, fileName().replace(/\.[^.]+$/, '') + '.png');
      if (p) toast('Exported image');
    } catch (e) { toast('Export failed: ' + e.message, true); }
  }

  // ---------- edit commands ----------
  function addComponent(type, wx, wy) {
    let chipId = null;
    if (typeof type === 'string' && type.startsWith('ic:')) {
      chipId = type.slice(3); type = 'ic';
      if (!LD.CHIPS[chipId]) return;
      if (chipsLocked()) { toast('Chips are locked in this challenge — click 🧪 Build freely to use them'); return; }
    }
    const d = DEFS[type];
    if (!d) return;
    mutate(() => {
      const c = { id: newId('c'), type, x: 0, y: 0, props: chipId ? { chip: chipId } : JSON.parse(JSON.stringify(d.defaults || {})) };
      autoName(c);
      const s = sizeOf(c);
      c.x = snap(wx - s.w / 2);
      c.y = snap(wy - s.h / 2);
      circuit.components.push(c);
      spawnAt.set(c.id, performance.now());
      selection = new Set([c.id]);
    });
    sfx('place');
  }
  function autoName(c) {
    const isIn = c.type === 'switch' || c.type === 'button';
    const isOut = c.type === 'bulb';
    if (!isIn && !isOut) return;
    if (!('name' in (DEFS[c.type].defaults || {})) && !(DEFS[c.type].props || []).some((p) => p.key === 'name')) return;
    const used = new Set(circuit.components.map((x) => String((x.props && x.props.name) || '').toUpperCase()));
    const pool = isIn ? 'ABCDEFGHIJKLMNOP'.split('') : ['X', 'Y', 'Z', 'W', 'V', 'U'];
    let name = pool.find((n) => !used.has(n));
    if (!name) { let i = 1; while (used.has((isIn ? 'IN' : 'OUT') + i)) i++; name = (isIn ? 'IN' : 'OUT') + i; }
    c.props.name = name;
  }
  function deleteSelection() {
    if (!selection.size) return;
    mutate(() => {
      circuit.components = circuit.components.filter((c) => !selection.has(c.id));
      const ids = new Set(circuit.components.map((c) => c.id));
      circuit.wires = circuit.wires.filter((w) => !selection.has(w.id) && ids.has(w.from.c) && ids.has(w.to.c));
      selection.clear();
    });
    sfx('delete');
  }
  function selectAll() {
    selection = new Set([...circuit.components.map((c) => c.id), ...circuit.wires.map((w) => w.id)]);
    needsRender = true; refreshProps();
  }
  function copySelection() {
    const comps = circuit.components.filter((c) => selection.has(c.id));
    if (!comps.length) return false;
    const ids = new Set(comps.map((c) => c.id));
    const wires = circuit.wires.filter((w) => ids.has(w.from.c) && ids.has(w.to.c));
    clipboard = JSON.parse(JSON.stringify({ components: comps, wires }));
    pasteCount = 0;
    return true;
  }
  function paste() {
    if (!clipboard) return;
    pasteCount++;
    const off = GRID * 2 * pasteCount;
    mutate(() => {
      const map = new Map();
      const newSel = new Set();
      for (const c of clipboard.components) {
        const n = JSON.parse(JSON.stringify(c));
        n.id = newId('c'); n.x += off; n.y += off;
        map.set(c.id, n.id);
        circuit.components.push(n);
        newSel.add(n.id);
      }
      for (const w of clipboard.wires) {
        const n = { id: newId('w'), from: { c: map.get(w.from.c), p: w.from.p }, to: { c: map.get(w.to.c), p: w.to.p } };
        circuit.wires.push(n);
        newSel.add(n.id);
      }
      selection = newSel;
    });
  }
  // Rotate the selection (or the whole circuit when nothing is selected) 90° as one rigid block.
  function rotateSelection(dir) {
    let comps = circuit.components.filter((c) => selection.has(c.id));
    const whole = !comps.length;
    if (whole) comps = circuit.components.slice();
    if (!comps.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of comps) { const b = bbox(c); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    const cx = snap((x0 + x1) / 2), cy = snap((y0 + y1) / 2);
    mutate(() => {
      for (const c of comps) {
        const b = bbox(c);
        const bx = b.x + b.w / 2, by = b.y + b.h / 2;
        const nx = dir > 0 ? cx - (by - cy) : cx + (by - cy);
        const ny = dir > 0 ? cy + (bx - cx) : cy - (bx - cx);
        c.rot = (((c.rot | 0) + (dir > 0 ? 1 : 3)) % 4);
        const s = rsize(c);
        c.x = snap(nx - s.w / 2);
        c.y = snap(ny - s.h / 2);
      }
    });
    sfx('place');
    if (whole) toast(dir > 0 ? '↻ Rotated the whole circuit' : '↺ Rotated the whole circuit');
  }
  function nudge(dx, dy) {
    const comps = circuit.components.filter((c) => selection.has(c.id));
    if (!comps.length) return;
    mutate(() => comps.forEach((c) => { c.x += dx; c.y += dy; }));
  }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    restore(undoStack.pop());
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
  }

  // ---------- view ----------
  function zoomAt(factor, sx, sy) {
    const nz = Math.min(4, Math.max(0.2, view.zoom * factor));
    const w = screenToWorld(sx, sy);
    view.zoom = nz;
    view.x = sx - w.x * nz;
    view.y = sy - w.y * nz;
    updateZoomLabel();
    needsRender = true;
  }
  function zoomCenter(factor) {
    const r = canvas.getBoundingClientRect();
    zoomAt(factor, r.width / 2, r.height / 2);
  }
  function contentBounds() {
    if (!circuit.components.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of circuit.components) {
      const b = bbox(c);
      x0 = Math.min(x0, b.x - 12); y0 = Math.min(y0, b.y - 4);
      x1 = Math.max(x1, b.x + b.w + 12); y1 = Math.max(y1, b.y + b.h + 4);
    }
    return { x0, y0, x1, y1 };
  }
  function fitView() {
    const r = canvas.getBoundingClientRect();
    const b = contentBounds();
    if (!b || !r.width) { view.x = 60; view.y = 60; view.zoom = 1; updateZoomLabel(); needsRender = true; return; }
    const pad = 60;
    const z = Math.min(2, Math.max(0.2, Math.min((r.width - pad * 2) / (b.x1 - b.x0), (r.height - pad * 2) / (b.y1 - b.y0))));
    view.zoom = z;
    view.x = (r.width - (b.x1 - b.x0) * z) / 2 - b.x0 * z;
    view.y = (r.height - (b.y1 - b.y0) * z) / 2 - b.y0 * z;
    updateZoomLabel();
    needsRender = true;
  }
  function updateZoomLabel() {
    $('zoomLabel').textContent = Math.round(view.zoom * 100) + '%';
  }

  // ---------- rendering ----------
  function resizeCanvas() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    needsRender = true;
  }

  function drawScene(g, opts) {
    // world-space drawing; caller sets transform
    // wires
    for (const w of circuit.wires) {
      const e = wireEnds(w);
      if (!e) continue;
      const pts = bezierPts(e[0], e[1]);
      const on = sim.outValue(w.from.c, w.from.p);
      if (opts.selection && selection.has(w.id)) {
        strokeBezier(g, pts, COLORS.accent, 8, 0.4);
      }
      const cOn = COLORS.wireOn || COLORS.on, cOff = COLORS.wireOff || COLORS.off;
      if (on) {
        if (COLORS.glowOn) { g.save(); g.shadowColor = COLORS.glow || cOn; g.shadowBlur = 10; strokeBezier(g, pts, cOn, 3.2, 1); g.restore(); }
        else strokeBezier(g, pts, cOn, 3.2, 1);
        if (opts.animate) {
          // travelling pulses show the direction the signal flows
          g.save();
          g.setLineDash([2, 16]);
          g.lineDashOffset = -animTime * 0.06;
          strokeBezier(g, pts, '#ffffff', 3.4, COLORS.glowOn ? 0.85 : 0.7);
          g.restore();
          animating = true;
        }
      } else {
        strokeBezier(g, pts, cOff, 2.6, 1);
      }
    }
    // components
    for (const c of circuit.components) {
      const d = DEFS[c.type];
      if (!d) continue;
      const sel = opts.selection && selection.has(c.id);
      g.save();
      g.translate(c.x, c.y);
      applyRot(g, c);
      const born = opts.animate && spawnAt.get(c.id);
      if (born) {
        const t = (performance.now() - born) / 260;
        if (t >= 1) spawnAt.delete(c.id);
        else {
          const s0 = sizeOf(c);
          const k = 1 + Math.sin(t * Math.PI) * 0.18 - (1 - t) * 0.25; // overshoot pop
          g.translate(s0.w / 2, s0.h / 2); g.scale(k, k); g.translate(-s0.w / 2, -s0.h / 2);
          g.globalAlpha = Math.min(1, t * 2);
          animating = true;
        }
      }
      try {
        drawComponent(g, c, { ins: sim.ins.get(c.id) || [], outs: sim.out.get(c.id) || [], st: sim.stateOf(c.id), selected: sel, time: animTime });
      } catch (err) { console.error('draw failed', c.type, err); }
      if (sel) {
        const s = sizeOf(c);
        g.strokeStyle = COLORS.accent;
        g.lineWidth = 1.5 / view.zoom;
        g.setLineDash([5 / view.zoom, 4 / view.zoom]);
        g.strokeRect(-5, -5, s.w + 10, s.h + 10);
        g.setLineDash([]);
      }
      g.restore();
    }
  }
  function strokeBezier(g, pts, color, width, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    g.bezierCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y, pts[3].x, pts[3].y);
    g.stroke();
    g.restore();
  }

  function render() {
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.width / dpr, H = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.canvas || '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    if (showGrid) {
      const step = GRID * 2 * view.zoom;
      if (step >= 7) {
        ctx.fillStyle = COLORS.grid || '#cbd5e1';
        const ox = ((view.x % step) + step) % step, oy = ((view.y % step) + step) % step;
        const s = Math.max(1, Math.min(2, view.zoom * 1.4));
        for (let x = ox; x < W; x += step) for (let y = oy; y < H; y += step) ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
    }

    ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y);
    animating = false;
    drawScene(ctx, { selection: true, animate: true });

    // hovered pin
    const hp = drag && drag.kind === 'wire' ? drag.target : hoverPin;
    if (hp) {
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, 6, 0, Math.PI * 2);
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // wire being dragged
    if (drag && drag.kind === 'wire') {
      const anchor = drag.anchor;
      const end = drag.target ? drag.target : { x: mouse.wx, y: mouse.wy };
      const pts = drag.from ? bezierPts(anchor, end.dx != null ? end : { x: end.x, y: end.y, dx: Math.sign(anchor.x - end.x) || -1, dy: 0 })
        : bezierPts(end.dx != null ? end : { x: end.x, y: end.y, dx: Math.sign(anchor.x - end.x) || 1, dy: 0 }, anchor);
      ctx.save();
      ctx.setLineDash([6, 4]);
      strokeBezier(ctx, pts, COLORS.accent, 2.5, 1);
      ctx.restore();
    }
    // selection box
    if (drag && drag.kind === 'box') {
      const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
      const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
      ctx.fillStyle = 'rgba(37,99,235,0.08)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 1 / view.zoom;
      ctx.strokeRect(x, y, w, h);
    }

    $('empty-hint').classList.toggle('hidden', circuit.components.length > 0);
    $('statusCounts').textContent = `${circuit.components.length} components · ${circuit.wires.length} wires`;
  }

  function renderToPng() {
    const b = contentBounds();
    if (!b) return null;
    const pad = 20, scale = 2;
    const w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2;
    const off = document.createElement('canvas');
    off.width = Math.ceil(w * scale); off.height = Math.ceil(h * scale);
    const g = off.getContext('2d');
    g.fillStyle = COLORS.canvas || '#ffffff';
    g.fillRect(0, 0, off.width, off.height);
    g.setTransform(scale, 0, 0, scale, (pad - b.x0) * scale, (pad - b.y0) * scale);
    drawScene(g, { selection: false, animate: false });
    return off.toDataURL('image/png');
  }

  // ---------- frame loop ----------
  let last = performance.now();
  function frame(t) {
    const dt = Math.min(250, t - last);
    last = t;
    if (running) sim.time += dt;
    animTime += dt;
    let changed = false;
    try { changed = sim.settle(circuit, 100); } catch (e) { console.error(e); }
    if (changed) sparkleBulbs();
    if (changed || needsRender || animating) {
      needsRender = false;
      render();
      if (changed && selection.size === 1) refreshLiveProps();
    }
    requestAnimationFrame(frame);
  }

  // ---------- mouse ----------
  function updateMouse(e) {
    const r = canvas.getBoundingClientRect();
    mouse.sx = e.clientX - r.left;
    mouse.sy = e.clientY - r.top;
    const w = screenToWorld(mouse.sx, mouse.sy);
    mouse.wx = w.x; mouse.wy = w.y;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('mousedown', (e) => {
    canvas.focus();
    if (e.button === 0) closeCtxMenu();
    updateMouse(e);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      closeCtxMenu();
      drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, button: e.button, wx: mouse.wx, wy: mouse.wy };
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    const { wx, wy } = mouse;

    const pin = pinAt(wx, wy);
    if (pin) {
      if (pin.io === 'out') {
        drag = { kind: 'wire', from: { c: pin.c, p: pin.p }, anchor: pin, target: null };
      } else {
        const existing = wireToInput(pin.c, pin.p);
        if (existing) {
          const pre = snapshot();
          circuit.wires = circuit.wires.filter((w) => w !== existing);
          const src = byId.get(existing.from.c);
          const a = pinPos(src, 'out', existing.from.p);
          drag = { kind: 'wire', from: existing.from, anchor: a, target: null, removed: existing, pre };
        } else {
          drag = { kind: 'wire', to: { c: pin.c, p: pin.p }, anchor: pin, target: null };
        }
      }
      needsRender = true;
      return;
    }

    const comp = compAt(wx, wy);
    if (comp) {
      if (e.shiftKey) {
        if (selection.has(comp.id)) selection.delete(comp.id); else selection.add(comp.id);
      } else if (!selection.has(comp.id)) {
        selection = new Set([comp.id]);
      }
      const orig = new Map();
      for (const c of circuit.components) if (selection.has(c.id)) orig.set(c.id, { x: c.x, y: c.y });
      drag = { kind: 'move', x0: wx, y0: wy, orig, moved: false, comp };
      const d = DEFS[comp.type];
      if (d.interactive === 'momentary') {
        sim.stateOf(comp.id).pressed = true;
        drag.pressed = comp.id;
        sfx('on');
      }
      needsRender = true;
      refreshProps();
      return;
    }

    const wire = wireAt(wx, wy);
    if (wire) {
      if (e.shiftKey) {
        if (selection.has(wire.id)) selection.delete(wire.id); else selection.add(wire.id);
      } else selection = new Set([wire.id]);
      needsRender = true;
      refreshProps();
      return;
    }

    if (!e.shiftKey) selection.clear();
    drag = { kind: 'box', x0: wx, y0: wy, x1: wx, y1: wy, additive: e.shiftKey };
    needsRender = true;
    refreshProps();
  });

  window.addEventListener('mousemove', (e) => {
    updateMouse(e);
    if (!drag) {
      if (e.target !== canvas) return;
      const pin = pinAt(mouse.wx, mouse.wy);
      const changed = (pin && (!hoverPin || pin.c !== hoverPin.c || pin.p !== hoverPin.p || pin.io !== hoverPin.io)) || (!pin && hoverPin);
      hoverPin = pin;
      if (changed) needsRender = true;
      if (spaceDown) canvas.style.cursor = 'grab';
      else if (pin) canvas.style.cursor = 'crosshair';
      else {
        const c = compAt(mouse.wx, mouse.wy);
        canvas.style.cursor = c ? (DEFS[c.type].interactive ? 'pointer' : 'move') : (wireAt(mouse.wx, mouse.wy) ? 'pointer' : 'default');
      }
      setHint(pin ? (pin.io === 'out' ? 'Drag to an input pin to connect' : 'Drag to an output pin to connect') : '');
      return;
    }
    switch (drag.kind) {
      case 'pan':
        view.x = drag.vx + (e.clientX - drag.sx);
        view.y = drag.vy + (e.clientY - drag.sy);
        needsRender = true;
        break;
      case 'move': {
        const dx = mouse.wx - drag.x0, dy = mouse.wy - drag.y0;
        if (!drag.moved) {
          if (Math.hypot(dx, dy) * view.zoom < 4) return;
          drag.moved = true;
          checkpoint();
        }
        for (const [id, o] of drag.orig) {
          const c = byId.get(id);
          if (c) { c.x = snap(o.x + dx); c.y = snap(o.y + dy); }
        }
        needsRender = true;
        break;
      }
      case 'wire': {
        const pin = pinAt(mouse.wx, mouse.wy);
        drag.target = pin && ((drag.from && pin.io === 'in') || (drag.to && pin.io === 'out')) ? pin : null;
        needsRender = true;
        break;
      }
      case 'box':
        drag.x1 = mouse.wx; drag.y1 = mouse.wy;
        needsRender = true;
        break;
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (!drag) return;
    updateMouse(e);
    const d = drag;
    drag = null;
    needsRender = true;
    canvas.style.cursor = spaceDown ? 'grab' : 'default';

    if (d.kind === 'pan' && d.button === 2 && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) {
      openCtxMenu(e.clientX, e.clientY, d.wx, d.wy);
      return;
    }
    if (d.kind === 'move') {
      if (d.pressed) sim.stateOf(d.pressed).pressed = false;
      if (d.moved) {
        markDirty();
      } else if (DEFS[d.comp.type].interactive === 'toggle' && !e.shiftKey) {
        d.comp.props.on = !d.comp.props.on;
        sfx(d.comp.props.on ? 'on' : 'off');
        markDirty();
        refreshProps();
      }
    } else if (d.kind === 'wire') {
      const t = d.target;
      let from = null, to = null;
      if (t && d.from && t.io === 'in') { from = d.from; to = { c: t.c, p: t.p }; }
      if (t && d.to && t.io === 'out') { from = { c: t.c, p: t.p }; to = d.to; }
      if (from && to) {
        if (d.removed) { undoStack.push(d.pre); redoStack = []; } else checkpoint();
        circuit.wires = circuit.wires.filter((w) => !(w.to.c === to.c && w.to.p === to.p));
        circuit.wires.push({ id: newId('w'), from, to });
        reindex(); markDirty(); refreshProps();
        sfx('connect');
      } else if (d.removed) {
        undoStack.push(d.pre); redoStack = [];
        reindex(); markDirty(); refreshProps();
      }
    } else if (d.kind === 'box') {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if (x1 - x0 > 2 || y1 - y0 > 2) {
        const inside = (p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
        for (const c of circuit.components) {
          const b = bbox(c);
          if (b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0) selection.add(c.id);
        }
        for (const w of circuit.wires) {
          const ends = wireEnds(w);
          if (ends && inside(ends[0]) && inside(ends[1])) selection.add(w.id);
        }
        refreshProps();
      }
    }
  });

  canvas.addEventListener('dblclick', (e) => {
    updateMouse(e);
    const c = compAt(mouse.wx, mouse.wy);
    if (c && c.type === 'label') {
      const inp = document.querySelector('#props input[data-key="text"]');
      if (inp) { inp.focus(); inp.select(); }
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    updateMouse(e);
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    zoomAt(factor, mouse.sx, mouse.sy);
  }, { passive: false });

  // ---------- drag & drop (palette + files) ----------
  const stage = $('stage');
  stage.addEventListener('dragover', (e) => {
    const types = [...e.dataTransfer.types];
    if (types.includes('application/x-logicbench') || types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      stage.classList.add('drop-target');
    }
  });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop-target'));
  stage.addEventListener('drop', async (e) => {
    e.preventDefault();
    stage.classList.remove('drop-target');
    const type = e.dataTransfer.getData('application/x-logicbench');
    if (type) {
      updateMouse(e);
      addComponent(type, mouse.wx, mouse.wy);
      canvas.focus();
      return;
    }
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) {
      if (!(await confirmIfDirty())) return;
      const text = await file.text();
      let p = null;
      try { p = api.pathForFile ? api.pathForFile(file) : null; } catch (_) { p = null; }
      loadText(text, p || null);
    }
  });
  // stop the window from navigating to dropped files anywhere else
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  // ---------- palette ----------
  function buildPalette() {
    const list = $('paletteList');
    list.innerHTML = '';
    const q = ($('paletteSearch').value || '').trim().toLowerCase();
    const allowed = challenge && challenge.allowed ? new Set(challenge.allowed) : null;
    for (const cat of CATEGORIES) {
      const types = cat.types.filter((t) => DEFS[t] && (!q || DEFS[t].label.toLowerCase().includes(q) || t.includes(q) || cat.name.toLowerCase().includes(q)));
      if (!types.length) continue;
      const color = CAT_COLORS[cat.name] || '#7c5cff';
      const title = document.createElement('div');
      title.className = 'cat-title';
      title.style.setProperty('--cat', color);
      title.textContent = cat.name;
      list.appendChild(title);
      const grid = document.createElement('div');
      grid.className = 'cat-grid';
      for (const type of types) {
        const d = DEFS[type];
        const item = document.createElement('div');
        item.className = 'pal-item';
        item.style.setProperty('--cat', color);
        const locked = allowed && (cat.name === 'Gates' || cat.name === 'Flip-Flops') && !allowed.has(type);
        if (locked) item.classList.add('disabled');
        item.draggable = !locked;
        item.title = `${d.label}${d.description ? ' — ' + d.description : ''}`;
        const cv = document.createElement('canvas');
        const dpr = window.devicePixelRatio || 1;
        cv.width = 78 * dpr; cv.height = 50 * dpr;
        drawPreview(cv, type, dpr);
        const lbl = document.createElement('span');
        lbl.textContent = d.label;
        item.append(cv, lbl);
        item.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/x-logicbench', type);
          e.dataTransfer.effectAllowed = 'copy';
        });
        item.addEventListener('click', () => {
          if (locked) { toast(`${d.label} is locked in this challenge — click 🧪 Build freely to unlock every part`); return; }
          const r = canvas.getBoundingClientRect();
          const w = screenToWorld(r.width / 2, r.height / 2);
          addOffset = (addOffset + 1) % 8;
          addComponent(type, w.x + addOffset * 20 - 70, w.y + addOffset * 20 - 70);
        });
        grid.appendChild(item);
      }
      list.appendChild(grid);
    }
    buildChipPalette(list, q);
  }
  // "My Chips": the chips you made, plus the button that makes one
  function buildChipPalette(list, q) {
    const chips = chipList().filter((d) => !q || d.name.toLowerCase().includes(q));
    if (q && !chips.length && !'my chips'.includes(q)) return;
    const color = CAT_COLORS.Chips, locked = chipsLocked();
    const title = document.createElement('div');
    title.className = 'cat-title';
    title.style.setProperty('--cat', color);
    title.textContent = 'My Chips';
    list.appendChild(title);
    const grid = document.createElement('div');
    grid.className = 'cat-grid';
    const make = document.createElement('button');
    make.className = 'fun fun-chip pal-make';
    make.textContent = '🧩 Make a chip';
    make.title = 'Turn your circuit (or the selected parts) into one reusable part';
    make.addEventListener('click', () => run('makeChip'));
    grid.appendChild(make);
    if (!chips.length) {
      const p = document.createElement('p');
      p.className = 'pal-empty';
      p.textContent = 'Build something with switches, gates and bulbs, then make it a chip. It shows up here so you can use it again and again.';
      grid.appendChild(p);
    }
    for (const def of chips) {
      const item = document.createElement('div');
      item.className = 'pal-item' + (locked ? ' disabled' : '');
      item.style.setProperty('--cat', def.color || color);
      item.draggable = !locked;
      const io = LD.chipIO(def);
      item.title = `${def.name} — your chip: ${io.inputs.length} in, ${io.outputs.length} out. Drag it in, or right-click for more.`;
      const cv = document.createElement('canvas');
      const dpr = window.devicePixelRatio || 1;
      cv.width = 78 * dpr; cv.height = 50 * dpr;
      drawPreview(cv, 'ic:' + def.id, dpr);
      const lbl = document.createElement('span');
      lbl.textContent = def.name;
      item.append(cv, lbl);
      item.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-logicbench', 'ic:' + def.id);
        e.dataTransfer.effectAllowed = 'copy';
      });
      item.addEventListener('click', () => {
        if (locked) { toast('Chips are locked in this challenge — click 🧪 Build freely to use them'); return; }
        const r = canvas.getBoundingClientRect();
        const w = screenToWorld(r.width / 2, r.height / 2);
        addOffset = (addOffset + 1) % 8;
        addComponent('ic:' + def.id, w.x + addOffset * 20 - 70, w.y + addOffset * 20 - 70);
      });
      item.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        renderCtx([
          { head: `🧩 ${def.name}` },
          { icon: '🔍', label: 'Look inside / change it', act: () => lookInsideChip(def.id) },
          { icon: '✏️', label: 'Rename or recolour…', act: () => openChipDialog({ editId: def.id }) },
          { sep: true },
          { icon: '🗑', label: 'Delete chip', danger: true, act: () => deleteChip(def.id) },
        ], e.clientX, e.clientY);
      });
      grid.appendChild(item);
    }
    list.appendChild(grid);
  }
  $('paletteSearch').addEventListener('input', buildPalette);
  function drawPreview(cv, type, dpr) {
    const g = cv.getContext('2d');
    const c = type.startsWith('ic:') ? { id: 'preview', type: 'ic', x: 0, y: 0, props: { chip: type.slice(3) } }
      : { id: 'preview', type, x: 0, y: 0, props: JSON.parse(JSON.stringify(DEFS[type].defaults || {})) };
    if (type === 'label') c.props.text = 'Text';
    if (type === 'switch') c.props.on = true;
    const s = sizeOf(c);
    const pins = pinsOf(c);
    const left = pins.inputs.length ? -12 : -2, right = s.w + (pins.outputs.length ? 12 : 2);
    const bw = right - left, bh = s.h + 4;
    const scale = Math.min(1.1, (78 - 10) / bw, (50 - 8) / bh);
    g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (39 - (left + bw / 2) * scale), dpr * (25 - (s.h / 2) * scale));
    try {
      const lit = type === 'switch' || type === 'bulb' || type === 'high' || type === 'clock';
      if (c.type === 'ic') { drawComponent(g, c, { ins: [], outs: [], st: {}, selected: false, time: 0 }); return; }
      drawComponent(g, c, { ins: lit ? [1, 1, 1, 1] : [], outs: lit ? [1, 0] : [], st: {}, selected: false, time: 0 });
    } catch (e) { console.error('preview failed', type, e); }
  }

  // ---------- properties panel ----------
  let propsKey = '';
  function refreshProps(force) {
    const panel = $('props');
    const ids = [...selection];
    const key = ids.join(',') + '|' + (ids.length === 1 && byId.get(ids[0]) ? JSON.stringify(byId.get(ids[0]).props) : '') +
      (ids.length ? '' : `${circuit.components.length}/${circuit.wires.length}/${running}`);
    if (!force && key === propsKey && panel.childElementCount) return;
    if (panel.contains(document.activeElement) && isTextTarget(document.activeElement) && key.split('|')[0] === propsKey.split('|')[0]) {
      propsKey = key; return; // don't rebuild while the user types
    }
    propsKey = key;
    panel.innerHTML = '';

    if (!ids.length) {
      const gates = window.LogicChallenges ? window.LogicChallenges.countGates(circuit) : 0;
      panel.innerHTML = `
        <h3>🔌 Circuit</h3>
        <div class="kv"><span>Components</span><b>${circuit.components.length}</b></div>
        <div class="kv"><span>Gates &amp; flip-flops</span><b>${gates}</b></div>
        <div class="kv"><span>Wires</span><b>${circuit.wires.length}</b></div>
        <div class="kv"><span>Clocks</span><b>${running ? '▶ running' : '❚❚ paused'}</b></div>
        ${challenge ? `<h4>Current challenge</h4><div class="info-card" style="--cat:#f59e0b"><b>${esc(challenge.emoji || '🏆')} ${esc(challenge.title)}</b><br><span class="muted">${esc(challenge.goal)}</span>${challenge.kind === 'sequential' && challenge.steps ? `<ol class="steps">${challenge.steps.map((st) => `<li><b>${esc(st.label || '')}</b> <span class="muted">${esc(Object.entries(st.set || {}).map(([k, v]) => k + '=' + v).join(', '))}${st.expect ? ' → ' + esc(Object.entries(st.expect).map(([k, v]) => k + '=' + v).join(', ')) : ''}</span></li>`).join('')}</ol>` : ''}</div>` : ''}
        <h4>Tips</h4>
        <ul>
          <li>Drag parts in from the left.</li>
          <li>Drag pin → pin to make a wire.</li>
          <li>Click a switch to flip it.</li>
          <li>Hold a push button down.</li>
          <li>Right-click a part for more options.</li>
          <li>Wheel zooms, right-drag pans.</li>
          <li>Ctrl+K shows the truth table.</li>
          <li>🧩 <b>Make Chip</b> packs your circuit into one part you can reuse.</li>
        </ul>`;
      return;
    }
    if (ids.length > 1) {
      const nc = ids.filter((id) => byId.has(id)).length;
      panel.innerHTML = `<h3>${ids.length} items selected</h3><p class="muted">${nc} components, ${ids.length - nc} wires</p>`;
      panel.appendChild(actionRow());
      return;
    }
    const comp = byId.get(ids[0]);
    if (!comp) {
      panel.innerHTML = `<h3>Wire</h3><p class="muted">Signal: <b id="liveWire"></b></p>`;
      panel.appendChild(actionRow(true));
      refreshLiveProps();
      return;
    }
    const d = DEFS[comp.type];
    const catColor = CAT_COLORS[d.category] || '#7c5cff';
    const h = document.createElement('h3');
    h.textContent = `${CAT_EMOJI[d.category] || '🔧'} ${d.label}`;
    panel.appendChild(h);
    if (comp.type === 'ic') { chipProps(panel, comp); return; }
    if (d.description) {
      const card = document.createElement('div');
      card.className = 'info-card';
      card.style.setProperty('--cat', catColor);
      card.textContent = d.description;
      panel.appendChild(card);
    }
    if (d.truthTable) panel.appendChild(gateTruthTable(comp));
    for (const pr of d.props || []) if (!(pr.key === 'on' && d.interactive === 'toggle')) panel.appendChild(propField(comp, pr));
    if (d.interactive === 'toggle') {
      const f = document.createElement('div');
      f.className = 'field';
      f.innerHTML = '<label>State</label>';
      const b = document.createElement('button');
      b.textContent = comp.props.on ? 'ON — click to turn off' : 'OFF — click to turn on';
      b.addEventListener('click', () => { comp.props.on = !comp.props.on; markDirty(); refreshProps(true); });
      f.appendChild(b);
      panel.appendChild(f);
    }
    const live = document.createElement('div');
    live.id = 'livePins';
    live.className = 'live-pins';
    const lh = document.createElement('h4');
    lh.textContent = 'Live signals';
    panel.append(lh, live);
    panel.appendChild(actionRow());
    refreshLiveProps();
  }
  function chipProps(panel, comp) {
    const def = LD.chipOf(comp);
    panel.querySelector('h3').textContent = `🧩 ${def ? def.name : 'Missing chip'}`;
    const card = document.createElement('div');
    card.className = 'info-card';
    card.style.setProperty('--cat', (def && def.color) || CAT_COLORS.Chips);
    if (!def) {
      card.textContent = 'This chip is not in My Chips any more, so it does nothing. Delete it, or open a saved file that contains the chip.';
      panel.appendChild(card);
      panel.appendChild(actionRow());
      return;
    }
    const io = LD.chipIO(def);
    const list = (a) => (a.length ? a.map((p) => esc(p.name)).join(', ') : 'none');
    card.innerHTML = `Your own chip. <b>Inputs:</b> ${list(io.inputs)}<br><b>Outputs:</b> ${list(io.outputs)}` +
      (LD.chipStateful(def) ? '<br><span class="muted">It has memory inside, so each copy remembers on its own.</span>' : '');
    panel.appendChild(card);
    const acts = document.createElement('div');
    acts.className = 'chip-actions';
    const b1 = document.createElement('button');
    b1.textContent = '🔍 Look inside';
    b1.title = 'Open the circuit inside this chip to see or change it';
    b1.addEventListener('click', () => lookInsideChip(def.id));
    const b2 = document.createElement('button');
    b2.textContent = '✏️ Rename / colour';
    b2.addEventListener('click', () => openChipDialog({ editId: def.id }));
    acts.append(b1, b2);
    panel.appendChild(acts);
    if (!LD.chipStateful(def) && io.inputs.length && io.inputs.length <= 4 && window.LogicChallenges) {
      const tt = window.LogicChallenges.truthTable(def.circuit, LD, window.LogicSim);
      if (!tt.error) {
        const wrap = document.createElement('div');
        wrap.style.marginBottom = '12px';
        wrap.innerHTML = '<table class="tt"><tr>' + tt.inputs.map((n) => `<th>${esc(n)}</th>`).join('') +
          tt.outputs.map((n, i) => `<th class="out${i === 0 ? ' sep' : ''}">${esc(n)}</th>`).join('') + '</tr>' +
          tt.rows.map((r) => '<tr>' + r.in.map((v) => `<td class="v${v}">${v}</td>`).join('') +
            r.out.map((v, i) => `<td class="v${v === 1 ? 1 : 0}${i === 0 ? ' sep' : ''}">${esc(v)}</td>`).join('') + '</tr>').join('') + '</table>';
        panel.appendChild(wrap);
      }
    }
    const live = document.createElement('div');
    live.id = 'livePins';
    live.className = 'live-pins';
    const lh = document.createElement('h4');
    lh.textContent = 'Live signals';
    panel.append(lh, live);
    panel.appendChild(actionRow());
    refreshLiveProps();
  }
  function actionRow(wireOnly) {
    const row = document.createElement('div');
    row.className = 'row';
    if (!wireOnly) {
      const dup = document.createElement('button');
      dup.textContent = 'Duplicate';
      dup.addEventListener('click', () => { if (copySelection()) paste(); });
      row.appendChild(dup);
    }
    if (!wireOnly) {
      const rl = document.createElement('button');
      rl.textContent = '↺'; rl.title = 'Rotate left (Shift+R)';
      rl.addEventListener('click', () => rotateSelection(-1));
      const rr = document.createElement('button');
      rr.textContent = '↻ Rotate'; rr.title = 'Rotate right (R)';
      rr.addEventListener('click', () => rotateSelection(1));
      row.append(rl, rr);
    }
    const del = document.createElement('button');
    del.textContent = 'Delete';
    del.className = 'danger';
    del.addEventListener('click', deleteSelection);
    row.appendChild(del);
    return row;
  }
  function propField(comp, pr) {
    const f = document.createElement('div');
    f.className = 'field';
    const label = document.createElement('label');
    label.textContent = pr.label;
    f.appendChild(label);
    let input;
    const val = comp.props[pr.key];
    if (pr.type === 'select') {
      input = document.createElement('select');
      for (const o of pr.options || []) {
        const opt = document.createElement('option');
        opt.value = o.value; opt.textContent = o.label;
        if (String(o.value) === String(val)) opt.selected = true;
        input.appendChild(opt);
      }
    } else if (pr.type === 'checkbox') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!val;
    } else {
      input = document.createElement('input');
      input.type = pr.type === 'number' ? 'number' : pr.type === 'color' ? 'color' : 'text';
      if (pr.min != null) input.min = pr.min;
      if (pr.max != null) input.max = pr.max;
      if (pr.step != null) input.step = pr.step;
      input.value = val == null ? '' : val;
    }
    input.dataset.key = pr.key;
    const apply = () => {
      let v;
      if (pr.type === 'checkbox') v = input.checked;
      else if (pr.type === 'number') {
        v = Number(input.value);
        if (!Number.isFinite(v)) return;
        if (pr.min != null) v = Math.max(pr.min, v);
        if (pr.max != null) v = Math.min(pr.max, v);
        if (pr.step == null || pr.step >= 1) v = Math.round(v);
      } else if (pr.type === 'select') {
        const opt = (pr.options || []).find((o) => String(o.value) === input.value);
        v = opt ? opt.value : input.value;
      } else v = input.value;
      if (comp.props[pr.key] === v) return;
      mutate(() => { comp.props[pr.key] = v; });
    };
    if (pr.type === 'text') {
      input.addEventListener('input', () => {
        // live text edits: one undo step per focus session
        if (!input._cp) { checkpoint(); input._cp = true; }
        comp.props[pr.key] = input.value;
        reindex(); markDirty();
      });
      input.addEventListener('blur', () => { input._cp = false; });
    } else {
      input.addEventListener('change', apply);
    }
    f.appendChild(input);
    return f;
  }
  function refreshLiveProps() {
    const ids = [...selection];
    if (ids.length !== 1) return;
    const comp = byId.get(ids[0]);
    if (!comp) {
      const w = circuit.wires.find((x) => x.id === ids[0]);
      const el = $('liveWire');
      if (w && el) el.textContent = sim.outValue(w.from.c, w.from.p) ? '1 (on)' : '0 (off)';
      return;
    }
    const el = $('livePins');
    if (!el) return;
    const pins = pinsOf(comp);
    const ins = sim.ins.get(comp.id) || [], outs = sim.out.get(comp.id) || [];
    const chip = (name, v, dir) => `<span class="bit ${v ? 'on' : ''}">${dir} ${esc(name)} = ${v ? 1 : 0}</span>`;
    el.innerHTML = pins.inputs.map((p, i) => chip(p.name || 'in' + (i + 1), ins[i], '→')).join('') +
      pins.outputs.map((p, i) => chip(p.name || 'out' + (i + 1), outs[i], '←')).join('') || '<span class="muted">No pins</span>';
    const tt = $('gateTT');
    if (tt) {
      const idx = ins.slice(0, pins.inputs.length).reduce((a, v) => a * 2 + (v ? 1 : 0), 0);
      tt.querySelectorAll('tr[data-row]').forEach((tr) => tr.classList.toggle('cur', Number(tr.dataset.row) === idx));
    }
  }
  function gateTruthTable(comp) {
    const d = DEFS[comp.type];
    const n = pinsOf(comp).inputs.length;
    const wrap = document.createElement('div');
    wrap.style.marginBottom = '12px';
    if (n > 4) { wrap.innerHTML = '<p class="muted">Truth table hidden for more than 4 inputs.</p>'; return wrap; }
    const names = 'ABCD'.slice(0, n).split('');
    let html = '<table class="tt" id="gateTT"><tr>' + names.map((x) => `<th>${x}</th>`).join('') + '<th class="out sep">Out</th></tr>';
    for (let r = 0; r < (1 << n); r++) {
      const ins = names.map((_, i) => (r >> (n - 1 - i)) & 1);
      let out = 0;
      try { out = d.eval(ins, comp, {}, 0)[0] ? 1 : 0; } catch (_) { /* ignore */ }
      html += `<tr data-row="${r}">` + ins.map((v) => `<td class="v${v}">${v}</td>`).join('') + `<td class="v${out} sep">${out}</td></tr>`;
    }
    wrap.innerHTML = html + '</table>';
    return wrap;
  }
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // ---------- misc UI ----------
  let toastTimer = null;
  function toast(msg, isError) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('error', !!isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), isError ? 4000 : 1800);
  }
  function setHint(h) {
    $('statusHint').textContent = h;
  }
  function setRunning(v) {
    running = v;
    const b = $('runBtn');
    b.textContent = running ? '❚❚ Pause' : '▶ Run';
    b.classList.toggle('on', running);
    refreshProps(true);
  }


  // ---------- preferences ----------
  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem('logicbench.prefs') || '{}') || {}; } catch (_) { return {}; }
  }
  function savePrefs() {
    try { localStorage.setItem('logicbench.prefs', JSON.stringify({ theme: themeMode, sound: soundOn, progress, skipWelcome })); } catch (_) { /* storage unavailable */ }
  }

  // ---------- theme ----------
  function applyTheme(mode, opts) {
    themeMode = ['light', 'dark', 'auto'].includes(mode) ? mode : 'dark';
    theme = themeMode === 'auto' ? (systemDark && !systemDark.matches ? 'light' : 'dark') : themeMode;
    if (LD.setTheme) LD.setTheme(theme);
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll('[data-theme-mode]').forEach((b) => {
      const on = b.dataset.themeMode === themeMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    if (!(opts && opts.silent)) {
      savePrefs();
      toast(themeMode === 'auto' ? `💻 Auto theme (${theme} right now)` : theme === 'dark' ? '🌙 Dark mode' : '☀️ Light mode');
    }
    buildPalette();
    needsRender = true;
  }
  document.querySelectorAll('[data-theme-mode]').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.themeMode)));
  if (systemDark) {
    const onSys = () => { if (themeMode === 'auto') applyTheme('auto', { silent: true }); };
    if (systemDark.addEventListener) systemDark.addEventListener('change', onSys); else systemDark.addListener(onSys);
  }
  function updateSoundBtn() {
    $('soundBtn').textContent = soundOn ? '🔊' : '🔇';
    $('soundBtn').classList.toggle('on', soundOn);
  }

  // ---------- sound effects (synthesised, no files) ----------
  let audio = null;
  function tone(freq, start, dur, type, vol) {
    const t0 = audio.currentTime + start;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audio.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function sfx(kind) {
    if (!soundOn) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      switch (kind) {
        case 'on': tone(660, 0, 0.08, 'square', 0.05); tone(990, 0.05, 0.1, 'sine', 0.08); break;
        case 'off': tone(520, 0, 0.08, 'square', 0.05); tone(330, 0.05, 0.1, 'sine', 0.07); break;
        case 'place': tone(440, 0, 0.07, 'triangle', 0.1); tone(660, 0.04, 0.09, 'triangle', 0.08); break;
        case 'connect': tone(880, 0, 0.05, 'sine', 0.09); tone(1320, 0.04, 0.08, 'sine', 0.07); break;
        case 'delete': tone(300, 0, 0.12, 'sawtooth', 0.04); tone(180, 0.06, 0.14, 'sine', 0.06); break;
        case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.3, 'triangle', 0.12)); tone(1568, 0.48, 0.5, 'sine', 0.06); break;
        case 'fail': tone(392, 0, 0.18, 'triangle', 0.1); tone(311, 0.16, 0.3, 'triangle', 0.1); break;
      }
    } catch (_) { /* audio unavailable */ }
  }

  // ---------- particle effects (confetti + sparkles) ----------
  // two layers: sparkles on the stage, confetti on a top-layer popover above dialogs
  const layers = {
    stage: { cv: $('fx'), parts: [] },
    top: { cv: $('confetti'), parts: [] },
  };
  for (const L of Object.values(layers)) L.ctx = L.cv.getContext('2d');
  let fxRunning = false;
  function sizeFx() {
    const dpr = window.devicePixelRatio || 1;
    for (const L of Object.values(layers)) {
      const r = L.cv.getBoundingClientRect();
      L.cv.width = Math.max(1, Math.round(r.width * dpr)); L.cv.height = Math.max(1, Math.round(r.height * dpr));
    }
  }
  function fxLoop() {
    const dpr = window.devicePixelRatio || 1;
    let alive = 0;
    for (const L of Object.values(layers)) {
      const g = L.ctx;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, L.cv.width, L.cv.height);
      L.parts = L.parts.filter((p) => p.life > 0);
      alive += L.parts.length;
      for (const p of L.parts) {
        p.vy += p.g; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= 1;
        g.save();
        g.globalAlpha = Math.min(1, p.life / 30);
        g.translate(p.x, p.y); g.rotate(p.rot);
        g.fillStyle = p.color;
        if (p.kind === 'spark') { g.beginPath(); g.arc(0, 0, p.size, 0, Math.PI * 2); g.fill(); }
        else g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        g.restore();
      }
    }
    if (alive) requestAnimationFrame(fxLoop);
    else {
      fxRunning = false;
      try { if (layers.top.cv.matches(':popover-open')) layers.top.cv.hidePopover(); } catch (_) { /* no popover support */ }
    }
  }
  function startFx() { if (!fxRunning) { fxRunning = true; sizeFx(); requestAnimationFrame(fxLoop); } }
  function confetti() {
    try { if (!layers.top.cv.matches(':popover-open')) layers.top.cv.showPopover(); else { layers.top.cv.hidePopover(); layers.top.cv.showPopover(); } } catch (_) { /* ignore */ }
    sizeFx();
    const W = window.innerWidth, H = window.innerHeight;
    const colors = ['#7c5cff', '#22d3ee', '#4ade80', '#fbbf24', '#f43f5e', '#f472b6', '#ffffff'];
    for (let i = 0; i < 200; i++) {
      const fromLeft = i % 2 === 0;
      layers.top.parts.push({
        kind: 'confetti', x: fromLeft ? 0 : W, y: H * 0.8,
        vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 10), vy: -(10 + Math.random() * 11), g: 0.3,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, size: 7 + Math.random() * 7,
        color: colors[i % colors.length], life: 130 + Math.random() * 60,
      });
    }
    startFx();
  }
  function sparkleAt(sx, sy, color) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2.5;
      layers.stage.parts.push({ kind: 'spark', x: sx, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.02, rot: 0, vr: 0, size: 1.5 + Math.random() * 1.5, color: color || '#fde68a', life: 28 + Math.random() * 18 });
    }
    startFx();
  }
  function sparkleBulbs() {
    for (const c of circuit.components) {
      if (c.type !== 'bulb') continue;
      const lit = !!(sim.ins.get(c.id) || [])[0];
      const was = prevBulb.get(c.id);
      prevBulb.set(c.id, lit);
      if (lit && was === false && layers.stage.parts.length < 400) {
        const s0 = rsize(c);
        sparkleAt((c.x + s0.w / 2) * view.zoom + view.x, (c.y + s0.h / 2) * view.zoom + view.y, c.props.color);
      }
    }
  }

  // ---------- dialogs ----------
  function openDialog(id) { const d = $(id); if (!d.open) d.showModal(); }
  function closeDialog(id) { const d = $(id); if (d && d.open) d.close(); }
  function totalStars() { return Object.values(progress).reduce((a, b) => a + (b || 0), 0); }
  function maxStars() { return window.LogicChallenges ? window.LogicChallenges.list.length * 3 : 0; }
  function updateStars() {
    $('statusStars').textContent = maxStars() ? `⭐ ${totalStars()} / ${maxStars()}` : '';
  }
  function starsHtml(n) {
    return [1, 2, 3].map((i) => (i <= n ? '<span>★</span>' : '<span class="off">★</span>')).join('');
  }
  function showWelcome() {
    const n = window.LogicChallenges ? window.LogicChallenges.list.length : 0;
    const done = Object.values(progress).filter((v) => v > 0).length;
    $('welcomeProgress').textContent = n ? `🏆 ${done} of ${n} challenges solved · ⭐ ${totalStars()} stars` : '';
    $('skipWelcome').checked = skipWelcome;
    openDialog('welcomeDialog');
  }
  function showExamples() {
    const grid = $('examplesGrid');
    grid.innerHTML = '';
    for (const ex of window.LogicExamples || []) {
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML = `<div class="card-top"><span class="card-emoji">${esc(ex.emoji || '✨')}</span><b>${esc(ex.title)}</b></div>
        <small>${esc(ex.description)}</small>
        <div class="card-meta"><span class="chip">${esc(ex.level || '')}</span><span class="muted">Open →</span></div>`;
      b.addEventListener('click', async () => {
        closeDialog('examplesDialog');
        if (!(await confirmIfDirty())) return;
        loadData(JSON.parse(JSON.stringify(ex.circuit)), null, { name: ex.title, fit: true, quiet: true });
        toast(`${ex.emoji || '✨'} ${ex.title} — flip the switches!`);
        sfx('place');
      });
      grid.appendChild(b);
    }
    openDialog('examplesDialog');
  }
  function showChallenges() {
    const list = (window.LogicChallenges && window.LogicChallenges.list) || [];
    const grid = $('challengesGrid');
    grid.innerHTML = '';
    const lvl = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };
    list.forEach((ch, i) => {
      const best = progress[ch.id] || 0;
      const b = document.createElement('button');
      b.className = 'card' + (best ? ' done' : '');
      b.innerHTML = `<div class="card-top"><span class="card-emoji">${esc(ch.emoji || '🏆')}</span><div><b>${i + 1}. ${esc(ch.title)}</b><br><small class="lvl-${ch.level}">${lvl[ch.level] || ''}</small></div></div>
        <small>${esc(ch.story || ch.goal)}</small>
        <div class="card-meta"><span class="stars">${starsHtml(best)}</span>${ch.allowed ? `<span class="chip">only ${esc(ch.allowed.map((t) => (DEFS[t] ? DEFS[t].label : t)).join(', '))}</span>` : ''}</div>`;
      b.addEventListener('click', () => startChallenge(ch));
      grid.appendChild(b);
    });
    const pct = maxStars() ? (totalStars() / maxStars()) * 100 : 0;
    $('challengeProgress').firstElementChild.style.width = pct + '%';
    openDialog('challengesDialog');
  }
  async function startChallenge(ch) {
    closeDialog('challengesDialog');
    closeDialog('resultDialog');
    if (!(await confirmIfDirty())) return;
    loadData(JSON.parse(JSON.stringify(ch.starter)), null, { name: ch.title, fit: true, quiet: true, challenge: ch });
    toast(`${ch.emoji || '🏆'} ${ch.title}`);
  }
  function setChallenge(ch) {
    challenge = ch;
    const bar = $('challengeBar');
    if (!ch) { bar.hidden = true; bar.innerHTML = ''; buildPalette(); return; }
    bar.hidden = false;
    bar.innerHTML = `<span class="cb-emoji">${esc(ch.emoji || '🏆')}</span>
      <div class="cb-text"><span class="cb-title">${esc(ch.title)}</span><span class="cb-goal" title="${esc(ch.goal)}">${esc(ch.goal)}</span></div>
      <button id="cbHint" title="Show a hint">💡 Hint</button>
      <button id="cbCheck" class="fun fun-c">✔ Check</button>
      <button id="cbFree" class="fun fun-free" title="Leave the challenge and keep building with every part unlocked">🧪 Build freely</button>`;
    $('cbHint').addEventListener('click', () => toast('💡 ' + (ch.hint || 'Think about when the output should be 1.')));
    $('cbCheck').addEventListener('click', checkChallenge);
    $('cbFree').addEventListener('click', leaveChallenge);
    buildPalette();
  }
  // Drop the active challenge but keep what is on the canvas, with every part unlocked.
  function leaveChallenge() {
    if (!challenge) return;
    setChallenge(null);
    refreshProps(true);
    toast('🧪 Free Build — every part unlocked, build whatever you like');
  }
  // A blank canvas with no challenge. From inside a challenge, keep the circuit and just unlock everything.
  async function freeBuild() {
    closeDialog('welcomeDialog');
    if (challenge) return leaveChallenge();
    if (await cmdNew()) toast('🧪 Free Build — blank canvas, every part unlocked');
  }
  // ---------- custom chips ----------
  const CHIP_KEY = 'logicbench.chips';
  const CHIP_COLORS = ['#a78bfa', '#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#eab308'];
  const chipsLocked = () => !!(challenge && challenge.allowed);
  function validChip(d) {
    return !!(d && typeof d.id === 'string' && d.id && d.circuit && Array.isArray(d.circuit.components) && Array.isArray(d.circuit.wires));
  }
  function chipList() { return Object.values(LD.CHIPS).sort((a, b) => (a.created || 0) - (b.created || 0)); }
  function loadChips() {
    try {
      const all = JSON.parse(localStorage.getItem(CHIP_KEY) || '[]');
      if (Array.isArray(all)) all.forEach((d) => { if (validChip(d)) LD.setChip(d); });
    } catch (_) { /* storage unavailable */ }
  }
  function saveChips() {
    try { localStorage.setItem(CHIP_KEY, JSON.stringify(chipList())); } catch (_) { toast('Could not remember chips in this browser — save your circuit to keep them', true); }
  }
  // chips used by a circuit (nested ones too), for embedding in a saved file
  function usedChipDefs(c) {
    const ids = Object.keys(LD.chipsUsedBy(c));
    const defs = ids.map((id) => LD.CHIPS[id]).filter(Boolean);
    return defs.length ? defs : undefined;
  }
  // chips that arrive inside a file join My Chips (ones you already have are kept as they are)
  function mergeChips(list) {
    if (!Array.isArray(list)) return 0;
    let added = 0;
    for (const d of list) {
      if (!validChip(d) || LD.CHIPS[d.id]) continue;
      LD.setChip({ id: d.id, name: String(d.name || 'Chip').slice(0, 24), color: d.color || CHIP_COLORS[0], created: d.created || Date.now(), circuit: d.circuit });
      added++;
    }
    if (added) { saveChips(); buildPalette(); }
    return added;
  }
  // what goes into a new chip: the selected parts (two or more), else the whole canvas
  function chipSource() {
    const sel = circuit.components.filter((c) => selection.has(c.id));
    const comps = sel.length > 1 ? sel : circuit.components;
    const ids = new Set(comps.map((c) => c.id));
    const wires = circuit.wires.filter((w) => ids.has(w.from.c) && ids.has(w.to.c));
    return { circuit: JSON.parse(JSON.stringify({ components: comps, wires })), partial: comps !== circuit.components };
  }
  let chipDlg = null; // state of the open chip dialog
  function makeChipCmd() {
    if (challenge) { toast('Chips are made in Free Build — click 🧪 Build freely first'); return; }
    if (!circuit.components.some((c) => c.type !== 'label')) {
      toast('Build a circuit first: its switches become the chip\'s inputs and its bulbs become the outputs');
      return;
    }
    const editing = editingChipId ? LD.CHIPS[editingChipId] : null;
    openChipDialog(editing ? { prefill: editing } : {});
  }
  function openChipDialog(opts) {
    const editDef = opts.editId ? LD.CHIPS[opts.editId] : null;
    const src = editDef ? { circuit: editDef.circuit, partial: false } : chipSource();
    const io = LD.chipIO({ circuit: src.circuit });
    const base = editDef || opts.prefill;
    chipDlg = { editId: editDef ? editDef.id : null, src, io, color: base ? base.color : CHIP_COLORS[chipList().length % CHIP_COLORS.length] };
    $('chipTitle').textContent = editDef ? '🧩 Rename or recolour chip' : '🧩 Make a chip';
    $('chipSource').innerHTML = editDef ? 'Change the name or colour. Every copy of the chip updates.'
      : src.partial ? `Making a chip from the <b>${src.circuit.components.length} selected parts</b>.`
        : 'Making a chip from <b>everything on the canvas</b>. (Select some parts first to use only those.)';
    $('chipName').value = base ? base.name : '';
    $('chipName').placeholder = `e.g. Half Adder`;
    const sw = $('chipColors');
    sw.innerHTML = '';
    for (const col of CHIP_COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.style.setProperty('--sw', col);
      b.title = col;
      b.className = col === chipDlg.color ? 'on' : '';
      b.addEventListener('click', () => { chipDlg.color = col; sw.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
      sw.appendChild(b);
    }
    const fill = (el, pins, none) => { el.innerHTML = pins.length ? pins.map((p) => `<li>${esc(p.name)}</li>`).join('') : `<li class="none">${none}</li>`; };
    fill($('chipIns'), io.inputs, 'none — add a Switch');
    fill($('chipOuts'), io.outputs, 'none — add a Light Bulb');
    updateChipDialog();
    openDialog('chipDialog');
    setTimeout(() => { $('chipName').focus(); $('chipName').select(); }, 30);
  }
  function chipByName(name) {
    const n = name.trim().toLowerCase();
    return chipList().find((c) => c.name.toLowerCase() === n) || null;
  }
  function updateChipDialog() {
    if (!chipDlg) return;
    const name = $('chipName').value.trim(), note = $('chipNote'), btn = $('chipCreate');
    const same = name ? chipByName(name) : null;
    note.className = 'chip-note';
    btn.disabled = false;
    if (chipDlg.editId) {
      btn.textContent = 'Save';
      if (same && same.id !== chipDlg.editId) { note.textContent = `You already have a chip called “${same.name}”. Pick another name.`; note.classList.add('bad'); btn.disabled = true; }
      else note.textContent = '';
      return;
    }
    btn.textContent = same ? 'Replace chip' : 'Create chip';
    if (!chipDlg.io.outputs.length) {
      note.textContent = 'Add at least one Light Bulb: bulbs become the chip\'s output pins.';
      note.classList.add('bad'); btn.disabled = true;
    } else if (same && LD.chipsUsedBy(chipDlg.src.circuit)[same.id]) {
      note.textContent = `This circuit uses “${same.name}” inside it, so it can't replace it. Pick another name.`;
      note.classList.add('bad'); btn.disabled = true;
    } else if (same) {
      note.textContent = `You already have “${same.name}”. This replaces it, and every copy you've placed updates.`;
      note.classList.add('warn');
    } else if (!chipDlg.io.inputs.length) {
      note.textContent = 'No switches, so the chip will have no input pins (fine for something like a blinker).';
    } else note.textContent = 'Tip: name your switches and bulbs (right-click → Rename) to label the pins.';
  }
  $('chipName').addEventListener('input', updateChipDialog);
  $('chipName').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('chipCreate').disabled) { e.preventDefault(); $('chipCreate').click(); } });
  $('chipCancel').addEventListener('click', () => closeDialog('chipDialog'));
  $('chipCreate').addEventListener('click', () => {
    if (!chipDlg || $('chipCreate').disabled) return;
    const name = $('chipName').value.trim().slice(0, 24) || `Chip ${chipList().length + 1}`;
    if (chipDlg.editId) {
      const old = LD.CHIPS[chipDlg.editId];
      if (old) { LD.setChip(Object.assign({}, old, { name, color: chipDlg.color })); saveChips(); }
      afterChipChange();
      closeDialog('chipDialog');
      toast(`🧩 Chip saved as “${name}”`);
      return;
    }
    const same = chipByName(name);
    storeChip(same ? same.id : null, name, chipDlg.color, chipDlg.src.circuit);
    if (same && same.id === editingChipId && !chipDlg.src.partial) setClean();
    closeDialog('chipDialog');
    toast(same ? `🧩 “${name}” replaced — every copy now works the new way` : `🧩 “${name}” is ready — drag it in from My Chips (bottom left)`);
    sfx('place');
    scrollToChips();
  });
  function storeChip(id, name, color, chipCircuit) {
    const old = id ? LD.CHIPS[id] : null;
    const def = {
      id: id || 'chip' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, color, created: old ? old.created : Date.now(),
      circuit: JSON.parse(JSON.stringify({ components: chipCircuit.components, wires: chipCircuit.wires })),
    };
    LD.setChip(def);
    saveChips();
    afterChipChange();
    return def;
  }
  // a chip's pins may have changed: drop wires to pins that are gone and redraw
  function afterChipChange() {
    pruneWires(); reindex(); buildPalette(); refreshProps(true); updateChipBar(); needsRender = true;
  }
  function scrollToChips() {
    const t = [...document.querySelectorAll('#paletteList .cat-title')].find((x) => x.textContent === 'My Chips');
    const pal = $('palette');
    if (t && pal) pal.scrollTo({ top: Math.max(0, t.getBoundingClientRect().top - pal.getBoundingClientRect().top + pal.scrollTop - 8), behavior: 'smooth' });
  }
  async function lookInsideChip(id) {
    const def = LD.CHIPS[id];
    if (!def) return;
    if (!(await confirmIfDirty())) return;
    loadData(JSON.parse(JSON.stringify({ components: def.circuit.components, wires: def.circuit.wires })), null, { name: def.name, fit: true, quiet: true, editChip: id });
    toast(`🔍 Inside “${def.name}” — change it, then click 💾 Save chip`);
  }
  function setEditingChip(id) { editingChipId = id && LD.CHIPS[id] ? id : null; updateChipBar(); }
  function updateChipBar() {
    const bar = $('chipBar');
    const def = editingChipId ? LD.CHIPS[editingChipId] : null;
    if (!def) { editingChipId = null; bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `<span class="cb-emoji">🧩</span>
      <div class="cb-text"><span class="cb-title"></span><span class="cb-goal">Change the circuit, then save. Every copy of the chip updates.</span></div>
      <button id="chipSaveBtn" class="fun fun-chip">💾 Save chip</button>
      <button id="chipCloseBtn" class="ghost icon-only" title="Stop editing this chip (keeps the circuit on the canvas)">✕</button>`;
    bar.querySelector('.cb-title').textContent = `Inside chip “${def.name}”`;
    $('chipSaveBtn').addEventListener('click', saveEditedChip);
    $('chipCloseBtn').addEventListener('click', () => { setEditingChip(null); toast('Stopped editing the chip. This is now a normal circuit.'); });
  }
  function saveEditedChip() {
    const def = editingChipId ? LD.CHIPS[editingChipId] : null;
    if (!def) return;
    const io = LD.chipIO({ circuit });
    if (!io.outputs.length) { toast('A chip needs at least one Light Bulb for its outputs', true); return; }
    if (LD.chipsUsedBy(circuit)[def.id]) { toast(`“${def.name}” can't contain itself — remove that copy first`, true); return; }
    storeChip(def.id, def.name, def.color, circuit);
    setClean();
    toast(`🧩 “${def.name}” saved — every copy now works the new way`);
    sfx('place');
  }
  function deleteChip(id) {
    const def = LD.CHIPS[id];
    if (!def) return;
    const here = circuit.components.filter((c) => c.type === 'ic' && c.props.chip === id).length;
    const inside = chipList().filter((d) => d.id !== id && LD.chipsUsedBy(d.circuit)[id]).map((d) => d.name);
    let msg = `Delete the chip “${def.name}” from My Chips?`;
    if (here) msg += `\n\n${here} cop${here === 1 ? 'y is' : 'ies are'} on this canvas and will stop working.`;
    if (inside.length) msg += `\n\nThese chips use it inside and will stop working: ${inside.join(', ')}.`;
    if (!window.confirm(msg)) return;
    LD.removeChip(id);
    if (editingChipId === id) editingChipId = null;
    saveChips();
    afterChipChange();
    toast(`Deleted “${def.name}”`);
  }

  function checkChallenge() {
    if (!challenge) return;
    const res = window.LogicChallenges.check(challenge, circuit, LD, window.LogicSim);
    const list = window.LogicChallenges.list;
    const idx = list.indexOf(challenge);
    const next = list[idx + 1];
    const body = $('resultBody');
    const acts = $('resultActions');
    acts.innerHTML = '';
    const problems = [];
    if (res.missing && res.missing.length) problems.push(`Missing parts named: <b>${res.missing.map(esc).join(', ')}</b> (keep the original switches and bulbs).`);
    if (res.disallowed && res.disallowed.length) problems.push(`Not allowed in this challenge: <b>${res.disallowed.map((t) => esc(DEFS[t] ? DEFS[t].label : t)).join(', ')}</b>.`);
    const rows = res.rows || [];
    const inNames = challenge.inputs, outNames = challenge.outputs;
    let table = '';
    if (rows.length) {
      const seq = challenge.kind === 'sequential';
      const cell = (v) => (v == null ? '<td class="v0">–</td>' : `<td class="v${v ? 1 : 0}">${v}</td>`);
      table = '<div class="tt-wrap"><table class="tt"><tr>' + (seq ? '<th>#</th><th>Step</th>' : '') + inNames.map((n) => `<th>${esc(n)}</th>`).join('') +
        outNames.map((n, i) => `<th class="out${i === 0 ? ' sep' : ''}">${esc(n)} wanted</th><th class="out">${esc(n)} got</th>`).join('') + '<th></th></tr>' +
        rows.map((r, ri) => `<tr class="${r.ok ? 'good' : 'bad'}">` +
          (seq ? `<td class="v0">${r.step != null ? r.step : ri + 1}</td><td style="text-align:left;white-space:nowrap">${esc(r.label || '')}</td>` : '') +
          inNames.map((n) => cell(r.inputs ? r.inputs[n] : null)).join('') +
          outNames.map((n, i) => {
            const e = r.expected ? r.expected[n] : null, g = r.got ? r.got[n] : null;
            return `<td class="${e == null ? 'v0' : 'v' + (e ? 1 : 0)}${i === 0 ? ' sep' : ''}">${e == null ? '·' : e}</td>` + cell(g);
          }).join('') +
          `<td>${r.ok ? '✅' : '❌'}</td></tr>`).join('') + '</table></div>' +
        (seq ? '<p class="muted" style="margin:6px 0 0">The steps run in order, and the circuit keeps its memory between them. A “·” means that output isn’t checked on that step.</p>' : '');
    }
    if (res.pass) {
      const prev = progress[challenge.id] || 0;
      if (res.stars > prev) { progress[challenge.id] = res.stars; savePrefs(); updateStars(); }
      const msg = res.stars === 3 ? 'Perfect! Super efficient design!' : res.stars === 2 ? 'Great job! Can you do it with fewer gates?' : 'It works! Try using fewer gates for more stars.';
      body.innerHTML = `<div class="result-hero"><div class="big-emoji">🎉</div><h2>Challenge complete!</h2>
        <div class="result-stars">${starsHtml(res.stars)}</div><p class="muted">${msg} You used <b>${res.gateCount}</b> gate${res.gateCount === 1 ? '' : 's'}${challenge.stars && challenge.stars[3] != null ? ` (3 stars: ≤ ${challenge.stars[3]})` : ''}.</p></div>${table}`;
      addAction('Keep improving', false);
      addAction('All challenges', false, showChallenges);
      if (next) addAction(`Next: ${next.title} →`, true, () => startChallenge(next));
      openDialog('resultDialog');
      confetti();
      sfx('win');
    } else {
      const wrong = rows.filter((r) => !r.ok).length;
      body.innerHTML = `<div class="result-hero"><div class="big-emoji">🤔</div><h2>Not quite yet…</h2>
        <p class="muted">${rows.length ? `${rows.length - wrong} of ${rows.length} rows are right. The red rows show where your circuit behaves differently.` : ''}</p></div>
        ${problems.length ? `<div class="problems">${problems.join('<br>')}</div>` : ''}${table}
        <p class="muted">💡 Hint: ${esc(challenge.hint || '')}</p>`;
      addAction('Keep trying', true);
      openDialog('resultDialog');
      sfx('fail');
    }
    function addAction(label, primary, fn) {
      const b = document.createElement('button');
      b.textContent = label;
      if (primary) b.className = 'primary';
      if (fn) { b.type = 'button'; b.addEventListener('click', () => { closeDialog('resultDialog'); fn(); }); }
      acts.appendChild(b);
    }
  }
  function showTruthTable() {
    const body = $('truthBody');
    if (!window.LogicChallenges) return;
    const tt = window.LogicChallenges.truthTable(circuit, LD, window.LogicSim);
    if (tt.error) {
      body.innerHTML = `<div class="info-card" style="--cat:#fbbf24">${esc(tt.error)}</div><p class="muted">Add at least one <b>Switch</b> and one <b>Light Bulb</b> (or Hex Digit), then try again.</p>`;
    } else {
      body.innerHTML = '<div class="tt-wrap"><table class="tt"><tr>' + tt.inputs.map((n) => `<th>${esc(n)}</th>`).join('') +
        tt.outputs.map((n, i) => `<th class="out${i === 0 ? ' sep' : ''}">${esc(n)}</th>`).join('') + '</tr>' +
        tt.rows.map((r) => '<tr>' + r.in.map((v) => `<td class="v${v}">${v}</td>`).join('') +
          r.out.map((v, i) => `<td class="${v === 1 || v === 0 ? 'v' + v : 'v1'}${i === 0 ? ' sep' : ''}">${esc(v)}</td>`).join('') + '</tr>').join('') +
        '</table></div>';
    }
    openDialog('truthDialog');
  }


  // ---------- right-click context menu ----------
  const ctxEl = $('ctxMenu');
  const ctxOpen = () => !ctxEl.hidden;
  function closeCtxMenu() { if (!ctxEl.hidden) { ctxEl.hidden = true; ctxEl.innerHTML = ''; } }
  window.addEventListener('mousedown', (e) => { if (!ctxEl.contains(e.target) && e.button !== 2) closeCtxMenu(); }, true);
  window.addEventListener('blur', closeCtxMenu);
  window.addEventListener('resize', closeCtxMenu);
  canvas.addEventListener('wheel', closeCtxMenu, { passive: true });

  function focusProp(key) {
    refreshProps(true);
    requestAnimationFrame(() => {
      const inp = document.querySelector(`#props [data-key="${key}"]`);
      if (inp) { inp.focus(); if (inp.select) inp.select(); }
    });
  }
  function addNote(wx, wy, text) {
    mutate(() => {
      const c = { id: newId('c'), type: 'label', x: snap(wx), y: snap(wy), rot: 0, props: Object.assign({}, DEFS.label.defaults || {}, { text: text || 'Note' }) };
      circuit.components.push(c);
      spawnAt.set(c.id, performance.now());
      selection = new Set([c.id]);
    });
    sfx('place');
    focusProp('text');
  }
  function reorder(toFront) {
    const sel = circuit.components.filter((c) => selection.has(c.id));
    if (!sel.length) return;
    mutate(() => {
      const rest = circuit.components.filter((c) => !selection.has(c.id));
      circuit.components = toFront ? rest.concat(sel) : sel.concat(rest);
    });
  }
  function disconnectSelection() {
    const ids = new Set(circuit.components.filter((c) => selection.has(c.id)).map((c) => c.id));
    if (!circuit.wires.some((w) => ids.has(w.from.c) || ids.has(w.to.c))) { toast('No wires to disconnect'); return; }
    mutate(() => { circuit.wires = circuit.wires.filter((w) => !ids.has(w.from.c) && !ids.has(w.to.c)); });
    sfx('delete');
  }

  function openCtxMenu(cx, cy, wx, wy) {
    const items = [];
    const comp = compAt(wx, wy);
    const wire = comp ? null : wireAt(wx, wy);
    const sep = () => items.push({ sep: true });
    if (comp) {
      if (!selection.has(comp.id)) selection = new Set([comp.id]);
      const d = DEFS[comp.type];
      const many = selection.size > 1;
      items.push({ head: many ? `${selection.size} items selected` : `${CAT_EMOJI[d.category] || '🔧'} ${d.label}${comp.props && comp.props.name ? ' “' + comp.props.name + '”' : ''}` });
      if (!many) {
        if ((d.props || []).some((p) => p.key === 'name')) items.push({ icon: '✏️', label: comp.props.name ? 'Rename…' : 'Add a name…', act: () => focusProp('name') });
        if (comp.type === 'label') items.push({ icon: '✏️', label: 'Edit text…', act: () => focusProp('text') });
        if (comp.type === 'ic' && LD.chipOf(comp)) {
          items[0].head = `🧩 ${LD.chipOf(comp).name}`;
          items.push({ icon: '🔍', label: 'Look inside / change it', act: () => lookInsideChip(comp.props.chip) });
          items.push({ icon: '✏️', label: 'Rename or recolour chip…', act: () => openChipDialog({ editId: comp.props.chip }) });
        }
        if (d.interactive === 'toggle') items.push({ icon: comp.props.on ? '⭘' : '⏻', label: comp.props.on ? 'Turn off' : 'Turn on', act: () => { comp.props.on = !comp.props.on; sfx(comp.props.on ? 'on' : 'off'); markDirty(); refreshProps(true); } });
        const editable = (d.props || []).filter((p) => p.key !== 'name' && p.key !== 'text' && p.key !== 'on');
        if (editable.length) items.push({ icon: '⚙️', label: `Change ${editable.map((p) => p.label.toLowerCase()).join(', ')}…`, act: () => focusProp(editable[0].key) });
      }
      if (comp.type !== 'label') {
        const b = bbox(comp);
        items.push({ icon: '📝', label: 'Add a note next to it', act: () => addNote(b.x, b.y - 30, many ? 'Note' : (d.label + ' – note')) });
      }
      sep();
      items.push({ icon: '↻', label: 'Rotate right', key: 'R', act: () => rotateSelection(1) });
      items.push({ icon: '↺', label: 'Rotate left', key: 'Shift+R', act: () => rotateSelection(-1) });
      sep();
      items.push({ icon: '⧉', label: 'Duplicate', key: 'Ctrl+D', act: () => { if (copySelection()) paste(); } });
      items.push({ icon: '📋', label: 'Copy', key: 'Ctrl+C', act: () => { copySelection(); toast('Copied'); } });
      items.push({ icon: '✂️', label: 'Cut', key: 'Ctrl+X', act: () => { if (copySelection()) deleteSelection(); } });
      sep();
      items.push({ icon: '⬆️', label: 'Bring to front', act: () => reorder(true) });
      items.push({ icon: '⬇️', label: 'Send to back', act: () => reorder(false) });
      items.push({ icon: '🔌', label: 'Disconnect all wires', act: disconnectSelection });
      if (many && !challenge) items.push({ icon: '🧩', label: 'Make a chip from these parts…', act: makeChipCmd });
      sep();
      items.push({ icon: '🗑', label: many ? `Delete ${selection.size} items` : 'Delete', key: 'Del', danger: true, act: deleteSelection });
    } else if (wire) {
      selection = new Set([wire.id]);
      const on = sim.outValue(wire.from.c, wire.from.p);
      items.push({ head: `〰️ Wire (signal ${on ? '1 – on' : '0 – off'})` });
      items.push({ icon: '📝', label: 'Add a note here', act: () => addNote(wx + 10, wy - 30, 'Note') });
      sep();
      items.push({ icon: '🗑', label: 'Delete wire', key: 'Del', danger: true, act: deleteSelection });
    } else {
      selection.clear();
      items.push({ head: '🧪 Canvas' });
      items.push({ icon: '📝', label: 'Add a note here', act: () => addNote(wx, wy, 'Note') });
      const quick = [['switch', '🎛️'], ['button', '🔘'], ['clock', '⏱️'], ['bulb', '💡'], ['and', '🔀'], ['or', '🔀'], ['not', '🔀'], ['xor', '🔀'], ['nand', '🔀'], ['nor', '🔀']];
      const allowed = challenge && challenge.allowed ? new Set(challenge.allowed) : null;
      items.push({
        icon: '➕', label: 'Add part', sub: quick.filter(([t]) => DEFS[t] && (!allowed || DEFS[t].category !== 'Gates' || allowed.has(t)))
          .map(([t, ic]) => ({ icon: ic, label: DEFS[t].label, act: () => addComponent(t, wx, wy) })),
      });
      if (clipboard) items.push({ icon: '📋', label: 'Paste', key: 'Ctrl+V', act: paste });
      sep();
      items.push({ icon: '⬚', label: 'Select all', key: 'Ctrl+A', act: selectAll });
      if (circuit.components.length) {
        items.push({ icon: '↻', label: 'Rotate whole circuit right', key: 'R', act: () => rotateSelection(1) });
        items.push({ icon: '↺', label: 'Rotate whole circuit left', key: 'Shift+R', act: () => rotateSelection(-1) });
        items.push({ icon: '⤢', label: 'Fit to window', key: 'Ctrl+1', act: fitView });
        items.push({ icon: '▦', label: 'Truth table', key: 'Ctrl+K', act: showTruthTable });
        if (!challenge) items.push({ icon: '🧩', label: 'Make a chip from this circuit…', key: 'Ctrl+Shift+K', act: makeChipCmd });
      }
    }
    needsRender = true;
    refreshProps();
    renderCtx(items, cx, cy);
  }

  function renderCtx(items, cx, cy) {
    ctxEl.innerHTML = '';
    const build = (list, host) => {
      for (const it of list) {
        if (it.sep) { const hr = document.createElement('div'); hr.className = 'ctx-sep'; host.appendChild(hr); continue; }
        if (it.head) { const h = document.createElement('div'); h.className = 'ctx-head'; h.textContent = it.head; host.appendChild(h); continue; }
        const b = document.createElement('button');
        b.className = 'ctx-item' + (it.danger ? ' danger' : '') + (it.sub ? ' has-sub' : '');
        b.innerHTML = `<span class="ctx-ic">${it.icon || ''}</span><span class="ctx-label"></span>${it.key ? `<kbd>${it.key}</kbd>` : ''}${it.sub ? '<span class="ctx-arrow">▸</span>' : ''}`;
        b.querySelector('.ctx-label').textContent = it.label;
        if (it.sub) {
          const subEl = document.createElement('div');
          subEl.className = 'ctx ctx-sub';
          build(it.sub, subEl);
          b.appendChild(subEl);
        } else {
          b.addEventListener('click', (e) => { e.stopPropagation(); closeCtxMenu(); it.act(); canvas.focus(); });
        }
        host.appendChild(b);
      }
    };
    build(items, ctxEl);
    ctxEl.hidden = false;
    // keep the menu on screen
    const r = ctxEl.getBoundingClientRect();
    const x = Math.min(cx, window.innerWidth - r.width - 6), y = Math.min(cy, window.innerHeight - r.height - 6);
    ctxEl.style.left = Math.max(6, x) + 'px';
    ctxEl.style.top = Math.max(6, y) + 'px';
    ctxEl.classList.toggle('flip-sub', x + r.width + 200 > window.innerWidth);
    const first = ctxEl.querySelector('.ctx-item');
    if (first) first.focus({ preventScroll: true });
  }
  // keyboard navigation inside the menu
  ctxEl.addEventListener('keydown', (e) => {
    const items = [...ctxEl.querySelectorAll(':scope > .ctx-item')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeCtxMenu(); canvas.focus(); }
  });

  // ---------- command dispatcher ----------
  const textCmds = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', selectAll: 'selectAll', delete: 'delete' };
  async function run(cmd) {
    if (textCmds[cmd] && isTextTarget(document.activeElement)) {
      document.execCommand(textCmds[cmd]);
      return;
    }
    switch (cmd) {
      case 'new': return cmdNew();
      case 'open': return cmdOpen();
      case 'save': return save();
      case 'saveAs': return saveAs();
      case 'saveAndClose': if (await save()) api.closeWindow(); return;
      case 'exportPng': return exportPng();
      case 'undo': return undo();
      case 'redo': return redo();
      case 'cut': if (copySelection()) deleteSelection(); return;
      case 'copy': copySelection(); return;
      case 'paste': return paste();
      case 'duplicate': if (copySelection()) paste(); return;
      case 'delete': return deleteSelection();
      case 'rotateCW': return rotateSelection(1);
      case 'rotateCCW': return rotateSelection(-1);
      case 'selectAll': return selectAll();
      case 'zoomIn': return zoomCenter(1.2);
      case 'zoomOut': return zoomCenter(1 / 1.2);
      case 'zoomReset': { const r = canvas.getBoundingClientRect(); return zoomAt(1 / view.zoom, r.width / 2, r.height / 2); }
      case 'fit': return fitView();
      case 'toggleGrid':
        showGrid = !showGrid; $('gridBtn').classList.toggle('on', showGrid); needsRender = true; return;
      case 'toggleRun': return setRunning(!running);
      case 'resetSim': sim.reset(); needsRender = true; toast('Simulation reset'); return;
      case 'shortcuts': return openDialog('shortcutsDialog');
      case 'about': return openDialog('aboutDialog');
      case 'welcome': return showWelcome();
      case 'freeBuild': return freeBuild();
      case 'makeChip': return makeChipCmd();
      case 'examples': return showExamples();
      case 'challenges': return showChallenges();
      case 'truthTable': return showTruthTable();
      case 'toggleTheme': return applyTheme({ light: 'dark', dark: 'auto', auto: 'light' }[themeMode]);
      case 'themeLight': return applyTheme('light');
      case 'themeDark': return applyTheme('dark');
      case 'themeAuto': return applyTheme('auto');
      case 'toggleSound':
        soundOn = !soundOn; savePrefs(); updateSoundBtn(); if (soundOn) sfx('on'); toast(soundOn ? 'Sound on' : 'Sound off'); return;
    }
  }

  document.querySelectorAll('[data-cmd]').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.close) { const dl = b.closest('dialog'); if (dl) dl.close(); }
      run(b.dataset.cmd);
      if (!b.closest('dialog')) canvas.focus();
    });
  });

  api.onMenu((cmd) => run(cmd));
  if (api.onOpenFile) api.onOpenFile(({ path, content }) => loadText(content, path));

  // ---------- keyboard ----------
  window.addEventListener('keydown', (e) => {
    if (isTextTarget(e.target)) return;
    if (document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;

    // In Electron the application menu owns Ctrl shortcuts; in a browser handle them here.
    if (mod && !isElectron) {
      const k = e.key.toLowerCase();
      const map = { n: 'new', o: 'open', s: e.shiftKey ? 'saveAs' : 'save', e: 'exportPng', z: e.shiftKey ? 'redo' : 'undo', y: 'redo', x: 'cut', c: 'copy', v: 'paste', d: 'duplicate', a: 'selectAll', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', '0': 'zoomReset', '1': 'fit', g: 'toggleGrid', k: e.shiftKey ? 'makeChip' : 'truthTable', t: 'toggleTheme', m: 'toggleSound' };
      if (map[k]) { e.preventDefault(); run(map[k]); return; }
    }
    if (!isElectron && e.key === 'F5') { e.preventDefault(); run(e.shiftKey ? 'resetSim' : 'toggleRun'); return; }
    if (!isElectron && e.key === 'F1') { e.preventDefault(); run('shortcuts'); return; }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!isElectron || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); }
      return;
    }
    if ((e.key === 'r' || e.key === 'R') && !mod && !e.altKey) { e.preventDefault(); rotateSelection(e.shiftKey ? -1 : 1); return; }
    if (e.key === ' ' && !spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; e.preventDefault(); return; }
    if (e.key === 'Escape' && ctxOpen()) { closeCtxMenu(); return; }
    if (e.key === 'Escape') {
      if (drag && drag.kind === 'wire' && drag.removed) { circuit.wires.push(drag.removed); }
      if (drag && drag.kind === 'move' && drag.moved) { for (const [id, o] of drag.orig) { const c = byId.get(id); if (c) { c.x = o.x; c.y = o.y; } } undoStack.pop(); }
      drag = null; selection.clear(); needsRender = true; refreshProps(); return;
    }
    const step = e.shiftKey ? GRID * 5 : GRID;
    const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (arrows[e.key] && !mod) { e.preventDefault(); nudge(...arrows[e.key]); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') { spaceDown = false; canvas.style.cursor = 'default'; }
  });
  window.addEventListener('blur', () => { spaceDown = false; });

  // ---------- browser fallback (when not running inside Electron) ----------
  function browserApi() {
    const download = (data, name, type) => {
      const a = document.createElement('a');
      a.href = typeof data === 'string' && data.startsWith('data:') ? data : URL.createObjectURL(new Blob([data], { type }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      return name;
    };
    return {
      openFile: () => new Promise((resolve) => {
        const inp = document.getElementById('fileInput');
        inp.value = '';
        inp.onchange = async () => {
          const f = inp.files[0];
          resolve(f ? { path: f.name, content: await f.text() } : null);
        };
        inp.click();
      }),
      saveFile: async (path, content, name) => download(content, (path || name || 'Untitled.lgc').split(/[\\/]/).pop(), 'application/json'),
      saveFileAs: async (content, name) => download(content, name || 'Untitled.lgc', 'application/json'),
      exportPng: async (url, name) => download(url, name, 'image/png'),
      confirmDiscard: async () => (window.confirm('Discard unsaved changes?') ? 'discard' : 'cancel'),
      setDirty: () => {},
      closeWindow: () => {},
      onMenu: () => {},
      onOpenFile: () => {},
      pathForFile: () => null,
      platform: 'web',
    };
  }
  window.addEventListener('beforeunload', (e) => {
    if (!isElectron && dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  // ---------- boot ----------
  new ResizeObserver(() => { resizeCanvas(); if (fxRunning) sizeFx(); }).observe(canvas);
  resizeCanvas();
  applyTheme(themeMode, { silent: true });
  updateSoundBtn();
  updateStars();
  loadChips();
  buildPalette();
  updateTitle();
  updateZoomLabel();
  refreshProps(true);
  // test hook for automated checks
  window.__logicbench = { get circuit() { return circuit; }, get challenge() { return challenge; }, sim, view, run, addComponent, loadText, loadData, serialize, checkChallenge, selection: () => selection };
  requestAnimationFrame(frame);
  $('skipWelcome').addEventListener('change', (e) => { skipWelcome = e.target.checked; savePrefs(); });
  setTimeout(() => { if (!circuit.components.length && !filePath && !skipWelcome) showWelcome(); }, 150);
})();
