(function (root) {
  'use strict';

  var GRID = 10;
  // ---------- themes ----------
  var THEMES = {
    dark: {
      on: '#4ade80', off: '#64748b', stroke: '#94a3b8', fill: '#111a30', text: '#e2e8f0', accent: '#60a5fa',
      canvas: '#0b1020', grid: '#1e293b', wireOff: '#475569', wireOn: '#4ade80', glow: '#4ade80',
      label: '#e2e8f0', labelBg: 'rgba(30,41,59,0.9)', labelBorder: 'rgba(148,163,184,0.35)',
      glowOn: true, panel: '#05080f', offFill: '#334155', knob: '#cbd5e1',
      glassOff: 'rgba(148,163,184,0.14)', glassStroke: '#64748b', baseFill: '#475569',
      family: { and: '#60a5fa', or: '#fb923c', xor: '#c084fc', not: '#f472b6', ff: '#2dd4bf', input: '#4ade80', input2: '#facc15', output: '#fbbf24' },
      fills: { and: '#10213d', or: '#2b1a0e', xor: '#22123a', not: '#2d1024', ff: '#0c2a2a', input: '#0f2a1b', input2: '#2a2509', output: '#2b2110' },
      fillsOn: { and: '#1a3a6c', or: '#4b2b12', xor: '#3b2162', not: '#4e1a3a', ff: '#12504a', input: '#17482b', input2: '#4a4010', output: '#4a3912' }
    },
    light: {
      on: '#16a34a', off: '#94a3b8', stroke: '#334155', fill: '#ffffff', text: '#0f172a', accent: '#2563eb',
      canvas: '#f8fafc', grid: '#cbd5e1', wireOff: '#94a3b8', wireOn: '#16a34a', glow: '#16a34a',
      label: '#0f172a', labelBg: 'rgba(255,255,255,0.92)', labelBorder: 'rgba(51,65,85,0.35)',
      glowOn: false, panel: '#1e293b', offFill: '#cbd5e1', knob: '#ffffff',
      glassOff: '#e2e8f0', glassStroke: '#94a3b8', baseFill: '#cbd5e1',
      family: { and: '#2563eb', or: '#ea580c', xor: '#9333ea', not: '#db2777', ff: '#0d9488', input: '#16a34a', input2: '#ca8a04', output: '#d97706' },
      fills: { and: '#dbeafe', or: '#ffedd5', xor: '#f3e8ff', not: '#fce7f3', ff: '#ccfbf1', input: '#dcfce7', input2: '#fef9c3', output: '#fef3c7' },
      fillsOn: { and: '#bfdbfe', or: '#fed7aa', xor: '#e9d5ff', not: '#fbcfe8', ff: '#99f6e4', input: '#bbf7d0', input2: '#fde68a', output: '#fde68a' }
    }
  };
  var COLORS = {};
  var currentThemeName = 'dark';
  // which side of the body a name tag goes on
  var NAMED = { switch: 'in', button: 'in', clock: 'in', bulb: 'out', digit: 'out' };
  var nameProp = { key: 'name', label: 'Name', type: 'text' };

  var GATE_TYPES = ['and', 'or', 'nand', 'nor', 'xor', 'xnor'];
  var INVERTED = { nand: true, nor: true, xnor: true, not: true };
  var OR_FAMILY = { or: true, nor: true, xor: true, xnor: true };

  // ---------- helpers ----------
  function propsOf(comp) {
    var d = DEFS[comp.type];
    return Object.assign({}, d ? d.defaults : {}, comp.props || {});
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function gateInputs(comp) {
    var n = Math.round(+propsOf(comp).inputs);
    return clamp(isFinite(n) && n ? n : 2, 1, 8);
  }
  function parity(ins) { var s = 0; for (var i = 0; i < ins.length; i++) s += ins[i] ? 1 : 0; return s; }
  function all1(ins) { for (var i = 0; i < ins.length; i++) if (!ins[i]) return 0; return 1; }
  function any1(ins) { for (var i = 0; i < ins.length; i++) if (ins[i]) return 1; return 0; }

  function labelLines(comp) { return String(propsOf(comp).text == null ? '' : propsOf(comp).text).split('\n'); }

  // ---------- layout: size + pins per type ----------
  function layout(comp) {
    var t = comp.type, i;
    if (GATE_TYPES.indexOf(t) >= 0) {
      var n = gateInputs(comp);
      var h = Math.max(40, 20 * n);
      var w = 50 + (INVERTED[t] ? 10 : 0);
      var ins = [];
      for (i = 0; i < n; i++) ins.push({ x: -10, y: h / 2 + (i - (n - 1) / 2) * 20, name: String.fromCharCode(65 + i) });
      return { w: w, h: h, inputs: ins, outputs: [{ x: w + 10, y: h / 2, name: 'Y' }] };
    }
    if (t === 'ic') return chipLayout(comp);
    switch (t) {
      case 'buffer': return { w: 30, h: 40, inputs: [{ x: -10, y: 20, name: 'A' }], outputs: [{ x: 40, y: 20, name: 'Y' }] };
      case 'not': return { w: 40, h: 40, inputs: [{ x: -10, y: 20, name: 'A' }], outputs: [{ x: 50, y: 20, name: 'Y' }] };
      case 'switch': case 'button': case 'clock':
        return { w: 40, h: 40, inputs: [], outputs: [{ x: 50, y: 20, name: 'Q' }] };
      case 'high': case 'low':
        return { w: 30, h: 20, inputs: [], outputs: [{ x: 40, y: 10, name: 'Q' }] };
      case 'bulb': return { w: 40, h: 40, inputs: [{ x: -10, y: 20, name: 'A' }], outputs: [] };
      case 'digit':
        return { w: 50, h: 80, outputs: [], inputs: [
          { x: -10, y: 10, name: '1' }, { x: -10, y: 30, name: '2' },
          { x: -10, y: 50, name: '4' }, { x: -10, y: 70, name: '8' }] };
      case 'dff': return ff(60, [['D', 20], ['CLK', 40]], [['Q', 20], ['Q̅', 40]]);
      case 'tff': return ff(60, [['T', 20], ['CLK', 40]], [['Q', 20], ['Q̅', 40]]);
      case 'jkff': return ff(80, [['J', 20], ['CLK', 40], ['K', 60]], [['Q', 20], ['Q̅', 60]]);
      case 'srlatch': return ff(60, [['S', 20], ['R', 40]], [['Q', 20], ['Q̅', 40]]);
      case 'label': {
        var lines = labelLines(comp), fs = clamp(+propsOf(comp).fontSize || 16, 10, 48), max = 0;
        for (i = 0; i < lines.length; i++) max = Math.max(max, lines[i].length);
        return { w: Math.max(20, Math.round(0.6 * fs * max)), h: Math.max(20, Math.round(fs * 1.3 * lines.length)), inputs: [], outputs: [] };
      }
    }
    return { w: 40, h: 40, inputs: [], outputs: [] };
  }
  function ff(h, ins, outs) {
    return {
      w: 60, h: h,
      inputs: ins.map(function (p) { return { x: -10, y: p[1], name: p[0] }; }),
      outputs: outs.map(function (p) { return { x: 70, y: p[1], name: p[0] }; })
    };
  }
  function sizeOf(comp) { var L = layout(comp); return { w: L.w, h: L.h }; }
  function pinsOf(comp) {
    var L = layout(comp);
    return {
      inputs: L.inputs.map(function (p) { return { x: p.x, y: p.y, name: p.name }; }),
      outputs: L.outputs.map(function (p) { return { x: p.x, y: p.y, name: p.name }; })
    };
  }

  // ---------- definitions ----------
  var DEFS = {};
  function def(d) { DEFS[d.type] = d; }
  function numProp(key, label, min, max, step) { return { key: key, label: label, type: 'number', min: min, max: max, step: step || 1 }; }
  var inputsProp = numProp('inputs', 'Inputs', 2, 8, 1);

  def({ type: 'switch', description: 'A switch you click to turn a signal on (1) or off (0). It stays where you leave it.', label: 'Switch', category: 'Inputs', defaults: { on: false, name: '' }, interactive: 'toggle',
    props: [{ key: 'on', label: 'On', type: 'checkbox' }, nameProp],
    eval: function (ins, comp) { return [propsOf(comp).on ? 1 : 0]; } });
  def({ type: 'button', description: 'Gives a 1 only while you hold it down. Let go and it drops back to 0.', label: 'Push Button', category: 'Inputs', defaults: { name: '' }, interactive: 'momentary', props: [nameProp],
    eval: function (ins, comp, st) { return [st.pressed ? 1 : 0]; } });
  def({ type: 'clock', description: 'Flips between 0 and 1 by itself, over and over, like a heartbeat. Great for making counters tick.', label: 'Clock', category: 'Inputs', defaults: { period: 1000, name: '' },
    props: [numProp('period', 'Period (ms)', 50, 60000, 50), nameProp],
    eval: function (ins, comp, st, time) {
      var p = Math.max(2, +propsOf(comp).period || 1000);
      return [Math.floor((time || 0) / (p / 2)) % 2];
    } });
  def({ type: 'high', description: 'A wire that is always on (1). Use it when an input must stay powered.', label: 'High (1)', category: 'Inputs', defaults: {}, props: [], eval: function () { return [1]; } });
  def({ type: 'low', description: 'A wire that is always off (0). Use it to hold an input at zero.', label: 'Low (0)', category: 'Inputs', defaults: {}, props: [], eval: function () { return [0]; } });

  def({ type: 'bulb', description: 'Lights up when its input is 1. Use it to see what your circuit is doing.', label: 'Light Bulb', category: 'Outputs', defaults: { color: '#facc15', name: '' },
    props: [{ key: 'color', label: 'Color', type: 'color' }, nameProp], eval: function () { return []; } });
  def({ type: 'digit', description: 'Shows a number from 0 to F. Wire its four inputs (1, 2, 4, 8) to show a binary number as a hex digit.', label: 'Hex Digit', category: 'Outputs', defaults: { name: '' }, props: [nameProp], eval: function () { return []; } });

  var GATE_FN = {
    and: function (i) { return all1(i); },
    or: function (i) { return any1(i); },
    nand: function (i) { return 1 - all1(i); },
    nor: function (i) { return 1 - any1(i); },
    xor: function (i) { return parity(i) % 2; },
    xnor: function (i) { return 1 - parity(i) % 2; }
  };
  def({ type: 'buffer', truthTable: true, description: 'Copies its input straight to its output. It changes nothing, but it can tidy up a messy circuit.', label: 'Buffer', category: 'Gates', defaults: {}, props: [],
    eval: function (ins) { return [ins[0] ? 1 : 0]; } });
  def({ type: 'not', truthTable: true, description: 'Flips the signal: 1 becomes 0 and 0 becomes 1. Like a light switch wired backwards.', label: 'NOT', category: 'Gates', defaults: {}, props: [],
    eval: function (ins) { return [ins[0] ? 0 : 1]; } });
  var GATE_DESC = {
    and: "Lights up only when ALL of its inputs are on. Like needing two keys to open a safe.",
    or: "Lights up when AT LEAST ONE input is on. Like a door with two buttons that both ring the same bell.",
    nand: "The opposite of AND: it is on unless ALL inputs are on. It only turns off when every input is 1.",
    nor: "The opposite of OR: it is on only when ALL inputs are off. Any single 1 switches it off.",
    xor: "Lights up when the inputs are DIFFERENT. Like a hallway light with a switch at each end.",
    xnor: "Lights up when the inputs are the SAME. It is the opposite of XOR."
  };
  GATE_TYPES.forEach(function (t) {
    def({ type: t, label: t.toUpperCase(), category: 'Gates', description: GATE_DESC[t], truthTable: true, defaults: { inputs: 2 }, props: [inputsProp],
      eval: function (ins) { return [GATE_FN[t](ins)]; } });
  });

  function edge(ins, clkIdx, st) {
    var clk = ins[clkIdx] ? 1 : 0;
    var rising = clk === 1 && !st.prevClk;
    st.prevClk = clk;
    if (st.q === undefined) st.q = 0;
    return rising;
  }
  function qOut(st) { return [st.q, 1 - st.q]; }
  def({ type: 'dff', description: 'Remembers the D input each time the clock ticks up (goes from 0 to 1) and holds it until the next tick. It is one bit of memory.', label: 'D Flip-Flop', category: 'Flip-Flops', defaults: {}, props: [],
    eval: function (ins, comp, st) { if (edge(ins, 1, st)) st.q = ins[0] ? 1 : 0; return qOut(st); } });
  def({ type: 'tff', description: 'Flips its stored bit on each clock tick while T is 1. Chain them together to count in binary.', label: 'T Flip-Flop', category: 'Flip-Flops', defaults: {}, props: [],
    eval: function (ins, comp, st) { if (edge(ins, 1, st) && ins[0]) st.q = 1 - st.q; return qOut(st); } });
  def({ type: 'jkff', description: 'A flexible memory bit. On each clock tick: J=1 turns it on, K=1 turns it off, and both at once flips it.', label: 'JK Flip-Flop', category: 'Flip-Flops', defaults: {}, props: [],
    eval: function (ins, comp, st) {
      if (edge(ins, 1, st)) {
        var j = ins[0] ? 1 : 0, k = ins[2] ? 1 : 0;
        if (j && k) st.q = 1 - st.q; else if (j) st.q = 1; else if (k) st.q = 0;
      }
      return qOut(st);
    } });
  def({ type: 'srlatch', description: 'A simple memory. Give S a pulse to turn the output on and R a pulse to turn it off. Do not use both at once!', label: 'SR Latch', category: 'Flip-Flops', defaults: {}, props: [],
    eval: function (ins, comp, st) {
      if (st.q === undefined) st.q = 0;
      var s = ins[0] ? 1 : 0, r = ins[1] ? 1 : 0;
      if (s && r) return [0, 0];
      if (s) st.q = 1; else if (r) st.q = 0;
      return qOut(st);
    } });

  def({ type: 'label', description: 'A text note that helps explain your circuit. It does not touch the signals.', label: 'Label', category: 'Other', defaults: { text: 'Label', fontSize: 16 },
    props: [{ key: 'text', label: 'Text', type: 'text' }, numProp('fontSize', 'Font size', 10, 48, 1)],
    eval: function () { return []; } });

  // ---------- custom chips (integrated circuits) ----------
  // A chip is a saved circuit used as one part. Its switches and push buttons
  // become input pins and its light bulbs become output pins, each ordered top
  // to bottom (then left to right) and named after the part's name.
  // CHIPS maps chip id -> { id, name, color, circuit: { components, wires } }.
  // A placed chip is { type: 'ic', props: { chip: id } }; every copy runs its
  // own private simulation of the inner circuit, so copies keep their own memory.
  var CHIPS = {};
  var MAX_CHIP_DEPTH = 12;
  var ioCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var statefulCache = {};
  var evalDepth = 0;
  function chipOf(comp) {
    var id = comp && comp.props ? comp.props.chip : null;
    return id != null && Object.prototype.hasOwnProperty.call(CHIPS, id) ? CHIPS[id] : null;
  }
  function byPos(a, b) { return (a.y - b.y) || (a.x - b.x); }
  function pinName(c, prefix, i) {
    var n = c.props && c.props.name != null ? String(c.props.name).trim() : '';
    return n || prefix + (i + 1);
  }
  function chipIO(def) {
    var io = ioCache && ioCache.get(def);
    if (io) return io;
    var comps = (def && def.circuit && def.circuit.components) || [];
    var ins = comps.filter(function (c) { return c.type === 'switch' || c.type === 'button'; }).sort(byPos);
    var outs = comps.filter(function (c) { return c.type === 'bulb'; }).sort(byPos);
    io = {
      inputs: ins.map(function (c, i) { return { id: c.id, name: pinName(c, 'IN', i) }; }),
      outputs: outs.map(function (c, i) { return { id: c.id, name: pinName(c, 'OUT', i) }; })
    };
    if (ioCache) ioCache.set(def, io);
    return io;
  }
  // Ids of every chip used inside the given circuit, nested chips included.
  function chipsUsedBy(circuit, out, depth) {
    out = out || {};
    var comps = (circuit && circuit.components) || [];
    for (var i = 0; i < comps.length; i++) {
      if (comps[i].type !== 'ic') continue;
      var id = comps[i].props && comps[i].props.chip;
      if (id == null || out[id]) continue;
      out[id] = true;
      if (CHIPS[id] && (depth || 0) < MAX_CHIP_DEPTH) chipsUsedBy(CHIPS[id].circuit, out, (depth || 0) + 1);
    }
    return out;
  }
  // A chip "remembers" (must be held still while the simulator untangles
  // feedback, like a flip-flop) when it holds a flip-flop, a feedback loop of
  // its own, or another chip that remembers. Pure gate logic is not held.
  function chipStateful(def, depth) {
    if (!def) return false;
    if (Object.prototype.hasOwnProperty.call(statefulCache, def.id)) return statefulCache[def.id];
    if ((depth || 0) > MAX_CHIP_DEPTH) return true;
    statefulCache[def.id] = true; // provisional: a chip reaching itself counts as memory
    var comps = (def.circuit && def.circuit.components) || [], wires = (def.circuit && def.circuit.wires) || [];
    var res = false, i;
    for (i = 0; i < comps.length && !res; i++) {
      var c = comps[i], d = DEFS[c.type];
      if (d && d.category === 'Flip-Flops') res = true;
      else if (c.type === 'ic') res = chipStateful(chipOf(c), (depth || 0) + 1);
    }
    if (!res) { // look for a wire loop (depth-first search, white/grey/black)
      var next = {}, color = {};
      for (i = 0; i < comps.length; i++) next[comps[i].id] = [];
      for (i = 0; i < wires.length; i++) if (next[wires[i].from.c] && next[wires[i].to.c]) next[wires[i].from.c].push(wires[i].to.c);
      var visit = function (id) {
        color[id] = 1;
        var n = next[id];
        for (var k = 0; k < n.length; k++) {
          if (color[n[k]] === 1) return true;
          if (!color[n[k]] && visit(n[k])) return true;
        }
        color[id] = 2;
        return false;
      };
      for (i = 0; i < comps.length && !res; i++) if (!color[comps[i].id]) res = visit(comps[i].id);
    }
    statefulCache[def.id] = res;
    return res;
  }
  function setChip(def) { CHIPS[def.id] = def; statefulCache = {}; return def; }
  function removeChip(id) { delete CHIPS[id]; statefulCache = {}; }
  function getSimLib() {
    if (root.LogicSim) return root.LogicSim;
    if (typeof require === 'function') { try { return require('./sim.js'); } catch (e) { return null; } }
    return null;
  }
  function chipLayout(comp) {
    var def = chipOf(comp);
    if (!def) return { w: 80, h: 40, inputs: [], outputs: [] };
    var io = chipIO(def), nI = io.inputs.length, nO = io.outputs.length, m = Math.max(nI, nO, 1), i;
    var maxI = 0, maxO = 0;
    for (i = 0; i < nI; i++) maxI = Math.max(maxI, Math.min(8, io.inputs[i].name.length));
    for (i = 0; i < nO; i++) maxO = Math.max(maxO, Math.min(8, io.outputs[i].name.length));
    var nameLen = Math.min(20, String(def.name || 'Chip').length);
    var w = Math.ceil(Math.max(60, nameLen * 7.5 + 24, (maxI + maxO) * 6.5 + 36) / 10) * 10;
    var h = 20 + 20 * m, ins = [], outs = [];
    for (i = 0; i < nI; i++) ins.push({ x: -10, y: 30 + (m - nI) * 10 + i * 20, name: io.inputs[i].name });
    for (i = 0; i < nO; i++) outs.push({ x: w + 10, y: 30 + (m - nO) * 10 + i * 20, name: io.outputs[i].name });
    return { w: w, h: h, inputs: ins, outputs: outs };
  }
  function innerCircuit(def) {
    var c = JSON.parse(JSON.stringify(def.circuit || { components: [], wires: [] }));
    c.components = c.components || []; c.wires = c.wires || [];
    c.components.forEach(function (x) {
      x.props = x.props || {};
      if (x.type === 'button') { x.type = 'switch'; x.props.on = false; } // driven from outside like a switch
    });
    return c;
  }
  def({ type: 'ic', label: 'Chip', category: 'Chips', defaults: { chip: '' }, props: [],
    description: 'One of your own chips: a circuit you built, packed into a single part. Its switches are the input pins and its bulbs are the output pins.',
    isStateful: function (comp) { return chipStateful(chipOf(comp)); },
    eval: function (ins, comp, st, time) {
      var def = chipOf(comp), i;
      if (!def) return [];
      var io = chipIO(def), zeros = io.outputs.map(function () { return 0; });
      var S = getSimLib();
      if (!S || evalDepth >= MAX_CHIP_DEPTH) return zeros;
      if (st.def !== def || !st.inner) {
        st.def = def; st.inner = innerCircuit(def); st.sim = S.create(LogicDefs); st.byId = {};
        st.inner.components.forEach(function (x) { st.byId[x.id] = x; });
      }
      for (i = 0; i < io.inputs.length; i++) { var sw = st.byId[io.inputs[i].id]; if (sw) sw.props.on = !!ins[i]; }
      evalDepth++;
      try { st.sim.time = time || 0; st.sim.settle(st.inner, 100); } finally { evalDepth--; }
      return io.outputs.map(function (o) { var v = st.sim.ins.get(o.id); return v && v[0] ? 1 : 0; });
    } });

  var CATEGORIES = [
    { name: 'Inputs', types: ['switch', 'button', 'clock', 'high', 'low'] },
    { name: 'Outputs', types: ['bulb', 'digit'] },
    { name: 'Gates', types: ['buffer', 'not', 'and', 'or', 'nand', 'nor', 'xor', 'xnor'] },
    { name: 'Flip-Flops', types: ['dff', 'tff', 'jkff', 'srlatch'] },
    { name: 'Other', types: ['label'] }
  ];

  // ---------- drawing ----------
  var FONT = '"Segoe UI", system-ui, sans-serif';
  var TAU = Math.PI * 2;
  var FAMILY_OF = {
    and: 'and', nand: 'and', or: 'or', nor: 'or', xor: 'xor', xnor: 'xor', not: 'not', buffer: 'not',
    dff: 'ff', tff: 'ff', jkff: 'ff', srlatch: 'ff',
    switch: 'input', high: 'input', low: 'input', button: 'input2', clock: 'input2',
    bulb: 'output', digit: 'output'
  };
  var GATE_TEXT = { and: 'AND', nand: 'NAND', or: 'OR', nor: 'NOR', xor: 'XOR', xnor: 'XNOR', not: 'NOT', buffer: 'BUF' };
  var FF_TITLE = { dff: 'D FF', tff: 'T FF', jkff: 'JK FF', srlatch: 'SR' };

  function sig(arr, i) { return arr && arr[i] ? 1 : 0; }
  function famColor(t) { return COLORS.family[FAMILY_OF[t]] || COLORS.stroke; }
  function famFill(t, on) { var k = FAMILY_OF[t]; return (on ? COLORS.fillsOn[k] : COLORS.fills[k]) || COLORS.fill; }
  // '#rrggbb' / '#rgb' -> rgba(); anything else is returned unchanged
  function hexA(c, a) {
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || '');
    if (!m) return c;
    var h = m[1];
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    return 'rgba(' + parseInt(h.substr(0, 2), 16) + ',' + parseInt(h.substr(2, 2), 16) + ',' + parseInt(h.substr(4, 2), 16) + ',' + a + ')';
  }
  function glow(g, color, blur) {
    if (!COLORS.glowOn) return;
    g.shadowColor = color || COLORS.glow; g.shadowBlur = blur || 12;
  }

  function stubs(g, L, info, inEnd) {
    var i, p, v;
    g.lineWidth = 2.5; g.lineCap = 'round';
    for (i = 0; i < L.inputs.length; i++) {
      p = L.inputs[i]; v = sig(info.ins, i);
      g.save();
      g.strokeStyle = g.fillStyle = v ? COLORS.wireOn : COLORS.wireOff;
      if (v) glow(g, COLORS.glow, 6);
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(inEnd, p.y); g.stroke();
      g.beginPath(); g.arc(p.x, p.y, 3, 0, TAU); g.fill();
      g.restore();
    }
    for (i = 0; i < L.outputs.length; i++) {
      p = L.outputs[i]; v = sig(info.outs, i);
      g.save();
      g.strokeStyle = g.fillStyle = v ? COLORS.wireOn : COLORS.wireOff;
      if (v) glow(g, COLORS.glow, 6);
      g.beginPath(); g.moveTo(L.w, p.y); g.lineTo(p.x, p.y); g.stroke();
      g.beginPath(); g.arc(p.x, p.y, 3, 0, TAU); g.fill();
      g.restore();
    }
  }
  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function text(g, s, x, y, size, align, color, weight) {
    g.font = (weight || '') + ' ' + size + 'px ' + FONT;
    g.textAlign = align || 'center'; g.textBaseline = 'middle';
    g.fillStyle = color || COLORS.text; g.fillText(s, x, y);
  }
  // fill + stroke the current path with the family look; lit adds a glow
  function paint(g, t, lit, lw) {
    g.save();
    g.lineJoin = 'round'; g.lineWidth = lw || 2.5;
    g.fillStyle = famFill(t, lit); g.strokeStyle = famColor(t);
    if (lit) glow(g, COLORS.glow, 14);
    g.fill(); g.stroke();
    g.restore();
  }
  function bubble(g, t, lit, x, y) {
    g.beginPath(); g.arc(x, y, 5, 0, TAU);
    g.save();
    g.fillStyle = COLORS.canvas; g.strokeStyle = famColor(t); g.lineWidth = 2.5;
    if (lit) glow(g, COLORS.glow, 10);
    g.fill(); g.stroke();
    g.restore();
  }
  function tag(g, s, left, cy) {
    if (s.length > 18) s = s.substr(0, 17) + '…';
    g.save();
    g.font = 'bold 10px ' + FONT;
    var w = Math.ceil(g.measureText(s).width) + 12, x = left === null ? 0 : left;
    rr(g, x, cy - 8, w, 16, 8);
    g.fillStyle = COLORS.labelBg; g.fill();
    g.strokeStyle = COLORS.labelBorder; g.lineWidth = 1; g.stroke();
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = COLORS.label;
    g.fillText(s, x + 6, cy + 0.5);
    g.restore();
  }
  function tagWidth(g, s) {
    g.save(); g.font = 'bold 10px ' + FONT;
    var w = Math.ceil(g.measureText(s.length > 18 ? s.substr(0, 17) + '…' : s).width) + 12;
    g.restore(); return w;
  }
  // rounded 'card' used by the small input blocks
  function card(g, t, lit, w, h) {
    rr(g, 0, 0, w, h, 8); paint(g, t, lit, 2.5);
  }

  function drawGate(g, comp, L, info) {
    var t = comp.type, h = L.h, lit = sig(info.outs, 0) === 1, tx = 22;
    g.beginPath();
    if (t === 'and' || t === 'nand') {
      g.moveTo(0, 0); g.lineTo(30, 0);
      g.ellipse(30, h / 2, 20, h / 2, 0, -Math.PI / 2, Math.PI / 2);
      g.lineTo(0, h); g.closePath();
    } else if (t === 'buffer' || t === 'not') {
      g.moveTo(0, 0); g.lineTo(30, h / 2); g.lineTo(0, h); g.closePath();
      tx = 9;
    } else {
      g.moveTo(0, 0);
      g.quadraticCurveTo(28, 0, 50, h / 2);
      g.quadraticCurveTo(28, h, 0, h);
      g.quadraticCurveTo(12, h / 2, 0, 0);
      g.closePath();
      tx = 24;
    }
    paint(g, t, lit, 2.5);
    if (t === 'xor' || t === 'xnor') {
      g.save();
      g.strokeStyle = famColor(t); g.lineWidth = 2.5; g.lineCap = 'round';
      if (lit) glow(g, COLORS.glow, 10);
      g.beginPath(); g.moveTo(-8, 0); g.quadraticCurveTo(4, h / 2, -8, h); g.stroke();
      g.restore();
    }
    if (INVERTED[t]) bubble(g, t, lit, t === 'not' ? 35 : 55, h / 2);
    g.save();
    g.globalAlpha = 0.6;
    text(g, GATE_TEXT[t], tx, h / 2, tx === 9 ? 8 : 9, 'center', famColor(t), 'bold');
    g.restore();
  }

  function drawChip(g, comp, L, info) {
    var def = chipOf(comp), color = (def && def.color) || '#a78bfa', i, p, lit = false, nm;
    for (i = 0; i < L.outputs.length; i++) if (sig(info.outs, i)) lit = true;
    rr(g, 0, 0, L.w, L.h, 6);
    g.save();
    g.lineJoin = 'round'; g.lineWidth = 2.5;
    g.fillStyle = hexA(color, lit ? 0.32 : 0.16); g.strokeStyle = color;
    if (lit) glow(g, color, 14);
    g.fill(); g.stroke();
    g.restore();
    // notch, like a real chip
    g.save(); g.strokeStyle = color; g.lineWidth = 2;
    g.beginPath(); g.arc(L.w / 2, 0, 5, 0, Math.PI); g.stroke(); g.restore();
    nm = def ? String(def.name || 'Chip') : 'Missing chip';
    if (nm.length > 20) nm = nm.substr(0, 19) + '…';
    text(g, nm, L.w / 2, 13, 11, 'center', def ? color : COLORS.off, 'bold');
    if (!def) { text(g, '?', L.w / 2, 30, 12, 'center', COLORS.off, 'bold'); return; }
    for (i = 0; i < L.inputs.length; i++) {
      p = L.inputs[i]; nm = p.name.length > 8 ? p.name.substr(0, 7) + '…' : p.name;
      text(g, nm, 6, p.y, 9, 'left', sig(info.ins, i) ? COLORS.on : COLORS.text, 'bold');
    }
    for (i = 0; i < L.outputs.length; i++) {
      p = L.outputs[i]; nm = p.name.length > 8 ? p.name.substr(0, 7) + '…' : p.name;
      text(g, nm, L.w - 6, p.y, 9, 'right', sig(info.outs, i) ? COLORS.on : COLORS.text, 'bold');
    }
  }

  function drawFF(g, comp, L, info) {
    var t = comp.type, i, p, lit = sig(info.outs, 0) === 1;
    rr(g, 0, 0, L.w, L.h, 8); paint(g, t, lit, 2.5);
    for (i = 0; i < L.inputs.length; i++) {
      p = L.inputs[i];
      if (p.name === 'CLK') {
        g.strokeStyle = famColor(t); g.lineWidth = 2; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(1, p.y - 6); g.lineTo(10, p.y); g.lineTo(1, p.y + 6); g.stroke();
        text(g, 'CLK', 14, p.y, 9, 'left', COLORS.text, 'bold');
      } else text(g, p.name, 8, p.y, 12, 'left', COLORS.text, 'bold');
    }
    for (i = 0; i < L.outputs.length; i++) {
      p = L.outputs[i];
      if (p.name.length > 1) {
        text(g, p.name.charAt(0), L.w - 8, p.y, 12, 'right', COLORS.text, 'bold');
        g.strokeStyle = COLORS.text; g.lineWidth = 1.2; g.lineCap = 'butt';
        g.beginPath(); g.moveTo(L.w - 16, p.y - 8); g.lineTo(L.w - 8, p.y - 8); g.stroke();
      } else text(g, p.name, L.w - 8, p.y, 12, 'right', COLORS.text, 'bold');
    }
    g.save(); g.globalAlpha = 0.65;
    text(g, FF_TITLE[t], L.w / 2, L.h - 8, 9, 'center', famColor(t), 'bold');
    g.restore();
  }

  var SEGS = [
    [16, 14, 40, 14], [40, 14, 40, 40], [40, 40, 40, 66], [16, 66, 40, 66],
    [16, 40, 16, 66], [16, 14, 16, 40], [16, 40, 40, 40]
  ]; // a b c d e f g
  var HEX = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc',
    'abcdefg', 'abcdfg', 'abcefg', 'cdefg', 'adef', 'bcdeg', 'adefg', 'aefg'];
  var SEG_ON = '#ff5a3c';

  function fmtPeriod(p) {
    if (p < 1000) return Math.round(p) + ' ms';
    var hz = Math.round(100000 / p) / 100;
    return hz + ' Hz';
  }

  var DRAW = {
    switch: function (g, comp, L, info) {
      var on = !!propsOf(comp).on, t = 'switch';
      card(g, t, on, 40, 40);
      g.save();
      g.fillStyle = on ? COLORS.family.input : COLORS.offFill;
      if (on) glow(g, COLORS.glow, 10);
      rr(g, 6, 9, 28, 16, 8); g.fill();
      g.restore();
      g.save();
      g.fillStyle = on ? '#ffffff' : COLORS.knob; g.strokeStyle = on ? COLORS.family.input : COLORS.off; g.lineWidth = 1.5;
      g.beginPath(); g.arc(on ? 26 : 14, 17, 6.5, 0, TAU); g.fill(); g.stroke();
      g.restore();
      text(g, on ? '1' : '0', 20, 32, 10, 'center', on ? COLORS.family.input : COLORS.off, 'bold');
    },
    button: function (g, comp, L, info) {
      var pressed = !!(info.st && info.st.pressed), t = 'button', c = COLORS.family.input2;
      card(g, t, pressed, 40, 40);
      // socket
      g.fillStyle = COLORS.panel; g.strokeStyle = COLORS.off; g.lineWidth = 1;
      g.beginPath(); g.arc(20, 20, 14, 0, TAU); g.fill(); g.stroke();
      var cy = pressed ? 21 : 18;
      g.save();
      if (!pressed) { g.fillStyle = hexA(c, 0.45); g.beginPath(); g.arc(20, 22, 11.5, 0, TAU); g.fill(); }
      g.fillStyle = pressed ? c : hexA(c, 0.85); g.strokeStyle = pressed ? '#ffffff' : c; g.lineWidth = 1.5;
      if (pressed) glow(g, c, 12);
      g.beginPath(); g.arc(20, cy, 11, 0, TAU); g.fill(); g.stroke();
      g.restore();
      // highlight
      g.strokeStyle = 'rgba(255,255,255,' + (pressed ? 0.25 : 0.7) + ')'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.arc(20, cy, 7, Math.PI * 1.15, Math.PI * 1.55); g.stroke();
    },
    clock: function (g, comp, L, info) {
      var hi = sig(info.outs, 0) === 1, t = 'clock', c = COLORS.family.input2;
      card(g, t, hi, 40, 40);
      g.save();
      g.strokeStyle = hi ? c : COLORS.off; g.lineWidth = 2.2; g.lineJoin = 'miter'; g.lineCap = 'butt';
      if (hi) glow(g, c, 8);
      g.beginPath();
      g.moveTo(5, 24); g.lineTo(5, 10); g.lineTo(14, 10); g.lineTo(14, 24); g.lineTo(23, 24);
      g.lineTo(23, 10); g.lineTo(32, 10); g.lineTo(32, 24); g.lineTo(35, 24);
      g.stroke();
      g.restore();
      text(g, fmtPeriod(+propsOf(comp).period || 1000), 20, 32, 8, 'center', hi ? c : COLORS.off, 'bold');
    },
    high: function (g, comp, L) {
      rr(g, 0, 0, 30, 20, 6); paint(g, 'high', true, 2);
      text(g, '1', 15, 10.5, 13, 'center', COLORS.family.input, 'bold');
    },
    low: function (g, comp, L) {
      g.beginPath(); rr(g, 0, 0, 30, 20, 6);
      g.save();
      g.fillStyle = COLORS.offFill; g.strokeStyle = COLORS.off; g.lineWidth = 2;
      g.fill(); g.stroke();
      g.restore();
      text(g, '0', 15, 10.5, 13, 'center', COLORS.off, 'bold');
    },
    bulb: function (g, comp, L, info) {
      var on = sig(info.ins, 0) === 1, color = propsOf(comp).color || '#facc15', i, a, gr;
      // lead from the pin to the glass
      g.strokeStyle = on ? COLORS.wireOn : COLORS.wireOff; g.lineWidth = 2.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(0, 20); g.lineTo(8, 20); g.stroke();
      if (on) {
        // halo
        gr = g.createRadialGradient(20, 16, 4, 20, 16, COLORS.glowOn ? 34 : 28);
        gr.addColorStop(0, hexA(color, COLORS.glowOn ? 0.6 : 0.4));
        gr.addColorStop(1, hexA(color, 0));
        g.fillStyle = gr;
        g.beginPath(); g.arc(20, 16, COLORS.glowOn ? 34 : 28, 0, TAU); g.fill();
        // rays
        g.strokeStyle = hexA(color, COLORS.glowOn ? 0.85 : 0.7); g.lineWidth = 2; g.lineCap = 'round';
        g.beginPath();
        for (i = 0; i < 8; i++) {
          a = -Math.PI / 2 + (i + 0.5) * Math.PI / 4;
          g.moveTo(20 + Math.cos(a) * 17, 16 + Math.sin(a) * 17);
          g.lineTo(20 + Math.cos(a) * 22, 16 + Math.sin(a) * 22);
        }
        g.stroke();
      }
      // glass
      g.save();
      g.lineJoin = 'round';
      g.fillStyle = on ? color : COLORS.glassOff;
      g.strokeStyle = on ? color : COLORS.glassStroke; g.lineWidth = 2;
      if (on && COLORS.glowOn) { g.shadowColor = color; g.shadowBlur = 16; }
      g.beginPath();
      g.arc(20, 16, 12.08, 1.995, 1.147 + TAU, false);
      g.closePath();
      g.fill(); g.stroke();
      g.restore();
      // shine
      g.strokeStyle = on ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.arc(20, 16, 8, Math.PI * 1.05, Math.PI * 1.4); g.stroke();
      // filament
      g.strokeStyle = on ? '#ffffff' : COLORS.glassStroke; g.lineWidth = 1.4; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(16, 27); g.lineTo(17, 19); g.lineTo(20, 23); g.lineTo(23, 19); g.lineTo(24, 27); g.stroke();
      // screw base
      g.fillStyle = COLORS.baseFill; g.strokeStyle = COLORS.stroke; g.lineWidth = 1.5;
      rr(g, 14, 27, 12, 8, 2); g.fill(); g.stroke();
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(14, 30); g.lineTo(26, 30); g.moveTo(14, 33); g.lineTo(26, 33); g.stroke();
      g.fillStyle = COLORS.stroke;
      g.beginPath(); g.arc(20, 35, 3, 0, Math.PI); g.fill();
    },
    digit: function (g, comp, L, info) {
      var v = 0, i, lit, s, on, dx, dy;
      for (i = 0; i < 4; i++) if (sig(info.ins, i)) v |= (1 << i);
      rr(g, 0, 0, 50, 80, 8);
      g.save();
      g.fillStyle = COLORS.panel; g.strokeStyle = COLORS.family.output; g.lineWidth = 2.5; g.lineJoin = 'round';
      g.fill(); g.stroke();
      g.restore();
      lit = HEX[v];
      g.lineWidth = 4.5; g.lineCap = 'round';
      // unlit segments first, then lit ones with glow (one shadow state change)
      g.strokeStyle = 'rgba(255,90,60,0.13)';
      for (i = 0; i < 7; i++) {
        if (lit.indexOf('abcdefg'.charAt(i)) >= 0) continue;
        s = SEGS[i]; dx = Math.sign(s[2] - s[0]) * 2.5; dy = Math.sign(s[3] - s[1]) * 2.5;
        g.beginPath(); g.moveTo(s[0] + dx, s[1] + dy); g.lineTo(s[2] - dx, s[3] - dy); g.stroke();
      }
      g.save();
      g.strokeStyle = SEG_ON; g.shadowColor = SEG_ON; g.shadowBlur = 9;
      for (i = 0; i < 7; i++) {
        on = lit.indexOf('abcdefg'.charAt(i)) >= 0;
        if (!on) continue;
        s = SEGS[i]; dx = Math.sign(s[2] - s[0]) * 2.5; dy = Math.sign(s[3] - s[1]) * 2.5;
        g.beginPath(); g.moveTo(s[0] + dx, s[1] + dy); g.lineTo(s[2] - dx, s[3] - dy); g.stroke();
      }
      g.restore();
      g.lineCap = 'butt';
      for (i = 0; i < 4; i++) text(g, ['1', '2', '4', '8'][i], 7, 10 + 20 * i, 8, 'center', sig(info.ins, i) ? '#fbbf24' : '#64748b', 'bold');
    },
    label: function (g, comp, L) {
      var lines = labelLines(comp), fs = clamp(+propsOf(comp).fontSize || 16, 10, 48);
      for (var i = 0; i < lines.length; i++) text(g, lines[i], 0, fs * 0.65 + i * fs * 1.3, fs, 'left');
    }
  };

  function drawComponent(g, comp, info) {
    info = info || {};
    var L = layout(comp), t = comp.type, nm;
    g.save();
    if (t === 'label') { DRAW.label(g, comp, L); g.restore(); return; }
    var inEnd = OR_FAMILY[t] ? 10 : 0;
    stubs(g, L, info, inEnd);
    if (GATE_TYPES.indexOf(t) >= 0 || t === 'buffer' || t === 'not') drawGate(g, comp, L, info);
    else if (t === 'dff' || t === 'tff' || t === 'jkff' || t === 'srlatch') drawFF(g, comp, L, info);
    else if (t === 'ic') drawChip(g, comp, L, info);
    else if (DRAW[t]) DRAW[t](g, comp, L, info);
    else {
      g.fillStyle = COLORS.fill; g.strokeStyle = COLORS.stroke; g.lineWidth = 2;
      g.beginPath(); g.rect(0, 0, L.w, L.h); g.fill(); g.stroke();
    }
    nm = NAMED[t] ? propsOf(comp).name : '';
    if (nm) {
      nm = String(nm);
      if (NAMED[t] === 'in') tag(g, nm, -8 - tagWidth(g, nm), L.h / 2);
      else tag(g, nm, L.w + 8, L.h / 2);
    }
    g.restore();
  }

  function setTheme(name) {
    if (!THEMES[name]) return currentThemeName;
    currentThemeName = name;
    Object.assign(COLORS, THEMES[name]);
    return name;
  }
  function currentTheme() { return currentThemeName; }

  setTheme('dark');

  var LogicDefs = {
    GRID: GRID, DEFS: DEFS, CATEGORIES: CATEGORIES, sizeOf: sizeOf, pinsOf: pinsOf,
    drawComponent: drawComponent, COLORS: COLORS,
    CHIPS: CHIPS, setChip: setChip, removeChip: removeChip, chipOf: chipOf, chipIO: chipIO,
    chipStateful: chipStateful, chipsUsedBy: chipsUsedBy,
    THEMES: THEMES, setTheme: setTheme, currentTheme: currentTheme
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = LogicDefs;
  else root.LogicDefs = LogicDefs;
})(typeof window !== 'undefined' ? window : globalThis);
