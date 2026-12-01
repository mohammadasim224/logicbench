'use strict';
const assert = require('assert');
const LogicDefs = require('../src/components.js');
const LogicSim = require('../src/sim.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name); console.log(e.stack); process.exitCode = 1; }
}

// ---------- circuit builder ----------
function builder() {
  const circuit = { components: [], wires: [] };
  let nc = 0, nw = 0;
  return {
    circuit,
    add(type, props) {
      const id = 'c' + (++nc);
      circuit.components.push({ id, type, x: 0, y: 0, props: Object.assign({}, props) });
      return id;
    },
    wire(from, fp, to, tp) {
      circuit.wires.push({ id: 'w' + (++nw), from: { c: from, p: fp }, to: { c: to, p: tp } });
    },
    get(id) { return circuit.components.find(c => c.id === id); },
    set(id, props) { Object.assign(this.get(id).props, props); }
  };
}

console.log('LogicBench sim tests');

// ---------- gate truth tables ----------
const FN = {
  and: b => b.every(x => x), or: b => b.some(x => x),
  nand: b => !b.every(x => x), nor: b => !b.some(x => x),
  xor: b => b.filter(x => x).length % 2 === 1, xnor: b => b.filter(x => x).length % 2 === 0
};
for (const type of Object.keys(FN)) {
  for (const n of [2, 3]) {
    test(`${type} truth table (${n} inputs)`, () => {
      const b = builder(), sim = LogicSim.create(LogicDefs);
      const g = b.add(type, { inputs: n });
      const sw = [];
      for (let i = 0; i < n; i++) { const s = b.add('switch'); sw.push(s); b.wire(s, 0, g, i); }
      for (let m = 0; m < (1 << n); m++) {
        const bits = sw.map((_, i) => !!((m >> i) & 1));
        sw.forEach((s, i) => b.set(s, { on: bits[i] }));
        sim.settle(b.circuit);
        assert.strictEqual(sim.outValue(g, 0), FN[type](bits) ? 1 : 0, `${type} m=${m}`);
      }
    });
  }
}

test('NOT and buffer', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const s = b.add('switch'), n = b.add('not'), f = b.add('buffer');
  b.wire(s, 0, n, 0); b.wire(s, 0, f, 0);
  sim.settle(b.circuit);
  assert.strictEqual(sim.outValue(n, 0), 1); assert.strictEqual(sim.outValue(f, 0), 0);
  b.set(s, { on: true }); sim.settle(b.circuit);
  assert.strictEqual(sim.outValue(n, 0), 0); assert.strictEqual(sim.outValue(f, 0), 1);
});

test('unconnected inputs read 0; high/low constants', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const g = b.add('nor'), h = b.add('high'), l = b.add('low');
  sim.settle(b.circuit);
  assert.strictEqual(sim.outValue(g, 0), 1);
  assert.strictEqual(sim.outValue(h, 0), 1); assert.strictEqual(sim.outValue(l, 0), 0);
});

test('unit delay: chain of buffers propagates one stage per step', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const h = b.add('high'), a = b.add('buffer'), c = b.add('buffer');
  b.wire(h, 0, a, 0); b.wire(a, 0, c, 0);
  sim.step(b.circuit);
  assert.strictEqual(sim.outValue(a, 0), 0);
  sim.step(b.circuit);
  assert.strictEqual(sim.outValue(a, 0), 1); assert.strictEqual(sim.outValue(c, 0), 0);
  sim.step(b.circuit);
  assert.strictEqual(sim.outValue(c, 0), 1);
});

test('stale entries removed; reset clears', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const s = b.add('switch'), g = b.add('not');
  b.wire(s, 0, g, 0);
  sim.settle(b.circuit);
  assert.ok(sim.out.has(g));
  b.circuit.components.pop(); b.circuit.wires.pop();
  sim.settle(b.circuit);
  assert.ok(!sim.out.has(g) && !sim.ins.has(g) && !sim.st.has(g));
  sim.time = 55; sim.reset();
  assert.strictEqual(sim.time, 0); assert.strictEqual(sim.out.size, 0);
});

// ---------- sequential ----------
test('SR latch from cross-coupled NORs holds after S released', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const S = b.add('switch'), R = b.add('switch');
  const n1 = b.add('nor'), n2 = b.add('nor'); // n1 = Q, n2 = Qbar
  b.wire(R, 0, n1, 0); b.wire(n2, 0, n1, 1);
  b.wire(S, 0, n2, 0); b.wire(n1, 0, n2, 1);
  b.set(S, { on: true }); sim.settle(b.circuit);
  assert.deepStrictEqual([sim.outValue(n1, 0), sim.outValue(n2, 0)], [1, 0]);
  b.set(S, { on: false }); sim.settle(b.circuit);
  assert.deepStrictEqual([sim.outValue(n1, 0), sim.outValue(n2, 0)], [1, 0], 'holds 1');
  b.set(R, { on: true }); sim.settle(b.circuit);
  assert.deepStrictEqual([sim.outValue(n1, 0), sim.outValue(n2, 0)], [0, 1]);
  b.set(R, { on: false }); sim.settle(b.circuit);
  assert.deepStrictEqual([sim.outValue(n1, 0), sim.outValue(n2, 0)], [0, 1], 'holds 0');
});

test('dff captures on rising edge only', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const D = b.add('switch'), C = b.add('switch'), f = b.add('dff');
  b.wire(D, 0, f, 0); b.wire(C, 0, f, 1);
  const q = () => [sim.outValue(f, 0), sim.outValue(f, 1)];
  sim.settle(b.circuit);
  assert.deepStrictEqual(q(), [0, 1], 'initial q=0');
  b.set(D, { on: true }); sim.settle(b.circuit);
  assert.deepStrictEqual(q(), [0, 1], 'D alone does nothing');
  b.set(C, { on: true }); sim.settle(b.circuit);
  assert.deepStrictEqual(q(), [1, 0], 'rising edge captures D=1');
  b.set(D, { on: false }); sim.settle(b.circuit);
  assert.deepStrictEqual(q(), [1, 0], 'D change while clk high ignored');
  b.set(C, { on: false }); sim.settle(b.circuit);
  assert.deepStrictEqual(q(), [1, 0], 'falling edge ignored');
  b.set(C, { on: true }); sim.settle(b.circuit);
  assert.deepStrictEqual(q(), [0, 1], 'next rising edge captures D=0');
});

test('jkff: hold, set, reset, toggle', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const J = b.add('switch'), K = b.add('switch'), C = b.add('switch'), f = b.add('jkff');
  b.wire(J, 0, f, 0); b.wire(C, 0, f, 1); b.wire(K, 0, f, 2);
  const pulse = () => {
    b.set(C, { on: true }); sim.settle(b.circuit);
    b.set(C, { on: false }); sim.settle(b.circuit);
    return sim.outValue(f, 0);
  };
  sim.settle(b.circuit);
  assert.strictEqual(pulse(), 0, 'J=K=0 holds');
  b.set(J, { on: true });
  assert.strictEqual(pulse(), 1, 'set');
  b.set(J, { on: false }); b.set(K, { on: true });
  assert.strictEqual(pulse(), 0, 'reset');
  b.set(J, { on: true });
  assert.strictEqual(pulse(), 1, 'toggle 0->1');
  assert.strictEqual(pulse(), 0, 'toggle 1->0');
  assert.strictEqual(sim.outValue(f, 1), 1, 'Qbar');
});

test('tff divides clock by 2 over time', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const clk = b.add('clock', { period: 100 }), hi = b.add('high'), f = b.add('tff');
  b.wire(hi, 0, f, 0); b.wire(clk, 0, f, 1);
  const at = t => { sim.time = t; sim.settle(b.circuit); return [sim.outValue(clk, 0), sim.outValue(f, 0)]; };
  const trace = [];
  for (let t = 0; t <= 450; t += 10) trace.push([t].concat(at(t)));
  const row = t => trace.find(r => r[0] === t);
  assert.strictEqual(row(0)[1], 0); assert.strictEqual(row(0)[2], 0);
  assert.strictEqual(row(60)[1], 1); assert.strictEqual(row(60)[2], 1, 'q=1 after first rising edge');
  assert.strictEqual(row(110)[1], 0); assert.strictEqual(row(110)[2], 1);
  assert.strictEqual(row(160)[2], 0, 'q=0 after second rising edge');
  assert.strictEqual(row(260)[2], 1); assert.strictEqual(row(360)[2], 0); assert.strictEqual(row(460 - 10)[2], 1);
  // clock edges vs q edges
  let clkEdges = 0, qEdges = 0;
  for (let i = 1; i < trace.length; i++) {
    if (trace[i][1] > trace[i - 1][1]) clkEdges++;
    if (trace[i][2] !== trace[i - 1][2]) qEdges++;
  }
  assert.ok(qEdges >= clkEdges - 1 && qEdges <= clkEdges, `q toggles once per clock rising edge (${qEdges}/${clkEdges})`);
});

test('srlatch: set, reset, hold, both high', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const S = b.add('switch'), R = b.add('switch'), f = b.add('srlatch');
  b.wire(S, 0, f, 0); b.wire(R, 0, f, 1);
  const q = () => [sim.outValue(f, 0), sim.outValue(f, 1)];
  sim.settle(b.circuit); assert.deepStrictEqual(q(), [0, 1]);
  b.set(S, { on: true }); sim.settle(b.circuit); assert.deepStrictEqual(q(), [1, 0]);
  b.set(S, { on: false }); sim.settle(b.circuit); assert.deepStrictEqual(q(), [1, 0], 'hold');
  b.set(R, { on: true }); sim.settle(b.circuit); assert.deepStrictEqual(q(), [0, 1]);
  b.set(S, { on: true }); sim.settle(b.circuit); assert.deepStrictEqual(q(), [0, 0], 'both high');
});

test('button is momentary via st.pressed', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const bt = b.add('button');
  sim.settle(b.circuit); assert.strictEqual(sim.outValue(bt, 0), 0);
  sim.stateOf(bt).pressed = true; sim.settle(b.circuit); assert.strictEqual(sim.outValue(bt, 0), 1);
  sim.stateOf(bt).pressed = false; sim.settle(b.circuit); assert.strictEqual(sim.outValue(bt, 0), 0);
});

// ---------- outputs ----------
test('digit and bulb accept inputs', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const sw = [0, 1, 2, 3].map(() => b.add('switch'));
  const d = b.add('digit'), bulb = b.add('bulb');
  sw.forEach((s, i) => b.wire(s, 0, d, i));
  b.wire(sw[0], 0, bulb, 0);
  b.set(sw[0], { on: true }); b.set(sw[2], { on: true }); b.set(sw[3], { on: true }); // 1+4+8 = 13
  sim.settle(b.circuit);
  assert.deepStrictEqual(sim.ins.get(d), [1, 0, 1, 1]);
  assert.deepStrictEqual(sim.ins.get(bulb), [1]);
  assert.deepStrictEqual(sim.out.get(d), []);
});

// ---------- adders ----------
function fullAdder(b, a, bb, cin) {
  const x1 = b.add('xor'), x2 = b.add('xor'), a1 = b.add('and'), a2 = b.add('and'), o = b.add('or');
  b.wire(a.c, a.p, x1, 0); b.wire(bb.c, bb.p, x1, 1);
  b.wire(x1, 0, x2, 0); b.wire(cin.c, cin.p, x2, 1);
  b.wire(a.c, a.p, a1, 0); b.wire(bb.c, bb.p, a1, 1);
  b.wire(x1, 0, a2, 0); b.wire(cin.c, cin.p, a2, 1);
  b.wire(a1, 0, o, 0); b.wire(a2, 0, o, 1);
  return { sum: { c: x2, p: 0 }, cout: { c: o, p: 0 } };
}

test('full adder from gates (all 8 rows)', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const A = b.add('switch'), B = b.add('switch'), C = b.add('switch');
  const fa = fullAdder(b, { c: A, p: 0 }, { c: B, p: 0 }, { c: C, p: 0 });
  for (let m = 0; m < 8; m++) {
    const a = m & 1, bb = (m >> 1) & 1, c = (m >> 2) & 1;
    b.set(A, { on: !!a }); b.set(B, { on: !!bb }); b.set(C, { on: !!c });
    sim.settle(b.circuit);
    const t = a + bb + c;
    assert.strictEqual(sim.outValue(fa.sum.c, 0), t & 1, `sum m=${m}`);
    assert.strictEqual(sim.outValue(fa.cout.c, 0), t >> 1, `cout m=${m}`);
  }
});

test('4-bit ripple adder drives hex digit', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const A = [0, 1, 2, 3].map(() => b.add('switch')), B = [0, 1, 2, 3].map(() => b.add('switch'));
  let carry = { c: b.add('low'), p: 0 };
  const sums = [];
  for (let i = 0; i < 4; i++) {
    const fa = fullAdder(b, { c: A[i], p: 0 }, { c: B[i], p: 0 }, carry);
    sums.push(fa.sum); carry = fa.cout;
  }
  const d = b.add('digit');
  sums.forEach((s, i) => b.wire(s.c, s.p, d, i));
  for (const [x, y] of [[3, 4], [7, 8], [9, 5], [15, 1], [6, 6], [0, 0]]) {
    A.forEach((s, i) => b.set(s, { on: !!((x >> i) & 1) }));
    B.forEach((s, i) => b.set(s, { on: !!((y >> i) & 1) }));
    sim.settle(b.circuit);
    const val = sim.ins.get(d).reduce((acc, v, i) => acc | (v << i), 0);
    assert.strictEqual(val, (x + y) & 15, `${x}+${y}`);
    assert.strictEqual(sim.outValue(carry.c, carry.p), (x + y) >> 4, `carry ${x}+${y}`);
  }
});

// ---------- robustness ----------
test('oscillator (NOT fed back) does not hang', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const n = b.add('not');
  b.wire(n, 0, n, 0);
  const t0 = Date.now();
  const changed = sim.settle(b.circuit, 50);
  assert.ok(changed); assert.ok(Date.now() - t0 < 1000);
  const v = sim.outValue(n, 0);
  sim.step(b.circuit);
  assert.notStrictEqual(sim.outValue(n, 0), v, 'keeps toggling');
  sim.settle(b.circuit); // default maxSteps
});

test('wires to missing components / bad pins are ignored', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const g = b.add('and');
  b.wire('nope', 0, g, 0); b.wire(g, 0, 'nope', 0); b.wire(g, 5, g, 9);
  sim.settle(b.circuit);
  assert.strictEqual(sim.outValue(g, 0), 0);
});

// ---------- components API ----------
const TYPES = Object.keys(LogicDefs.DEFS);

test('categories cover every type exactly once', () => {
  const listed = [].concat(...LogicDefs.CATEGORIES.map(c => c.types)).sort();
  assert.deepStrictEqual(listed, TYPES.slice().sort());
  assert.deepStrictEqual(LogicDefs.CATEGORIES.map(c => c.name), ['Inputs', 'Outputs', 'Gates', 'Flip-Flops', 'Other']);
});

test('every pin coordinate is a multiple of 10; pin x conventions', () => {
  for (const type of TYPES) {
    for (let n = 1; n <= 8; n++) {
      const comp = { id: 'x', type, x: 0, y: 0, props: { inputs: n } };
      const { w, h } = LogicDefs.sizeOf(comp), p = LogicDefs.pinsOf(comp);
      assert.ok(w > 0 && h > 0, type);
      for (const pin of p.inputs) {
        assert.strictEqual(pin.x, -10, `${type} in x`);
        assert.ok(pin.x % 10 === 0); assert.ok(pin.y % 10 === 0, `${type}/${n} in y=${pin.y}`);
      }
      for (const pin of p.outputs) {
        assert.strictEqual(pin.x, w + 10, `${type} out x`);
        assert.ok(pin.x % 10 === 0); assert.ok(pin.y % 10 === 0, `${type}/${n} out y=${pin.y}`);
      }
    }
  }
});

test('gate geometry matches spec', () => {
  const g = n => ({ id: 'g', type: 'and', x: 0, y: 0, props: { inputs: n } });
  assert.deepStrictEqual(LogicDefs.pinsOf(g(2)).inputs.map(p => p.y), [10, 30]);
  assert.deepStrictEqual(LogicDefs.pinsOf(g(3)).inputs.map(p => p.y), [10, 30, 50]);
  assert.deepStrictEqual(LogicDefs.sizeOf(g(2)), { w: 50, h: 40 });
  assert.deepStrictEqual(LogicDefs.sizeOf(g(5)), { w: 50, h: 100 });
  assert.deepStrictEqual(LogicDefs.sizeOf({ type: 'nand', props: { inputs: 3 } }), { w: 60, h: 60 });
  assert.strictEqual(LogicDefs.pinsOf({ type: 'nand', props: {} }).outputs[0].x, 70);
  assert.deepStrictEqual(LogicDefs.sizeOf({ type: 'digit' }), { w: 50, h: 80 });
  assert.deepStrictEqual(LogicDefs.pinsOf({ type: 'dff' }).outputs.map(p => p.y), [20, 40]);
  assert.deepStrictEqual(LogicDefs.pinsOf({ type: 'jkff' }).inputs.map(p => p.y), [20, 40, 60]);
  const lab = LogicDefs.sizeOf({ type: 'label', props: { text: 'Hello', fontSize: 20 } });
  assert.strictEqual(lab.w, 60);
  assert.strictEqual(LogicDefs.sizeOf({ type: 'label', props: { text: '', fontSize: 10 } }).w, 20);
});

test('drawComponent runs for every type against a stub context', () => {
  const g = new Proxy(function () {}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      return function () { return g; };
    },
    set() { return true }
  });
  for (const type of TYPES) {
    for (const n of [1, 2, 3, 8]) {
      for (const sigv of [0, 1]) {
        const comp = { id: 'x', type, x: 0, y: 0, props: { inputs: n, on: !!sigv } };
        const pins = LogicDefs.pinsOf(comp);
        const info = {
          ins: pins.inputs.map(() => sigv), outs: pins.outputs.map(() => sigv),
          st: { pressed: !!sigv, q: sigv }, selected: !!sigv
        };
        LogicDefs.drawComponent(g, comp, info);
      }
    }
    LogicDefs.drawComponent(g, { id: 'y', type, props: {} }, {});
  }
});

// ---------- themes, names, descriptions ----------
function recorder() {
  const calls = { save: 0, restore: 0, text: [] };
  const g = new Proxy(function () {}, {
    get(t, k) {
      if (k === 'measureText') return s => ({ width: 6 * String(s).length });
      if (k === 'save') return () => { calls.save++; };
      if (k === 'restore') return () => { calls.restore++; };
      if (k === 'fillText') return s => { calls.text.push(s); };
      if (k === '__calls') return calls;
      return function () { return g; };
    },
    set() { return true; }
  });
  return g;
}

test('setTheme mutates COLORS in place and defaults to dark', () => {
  const ref = LogicDefs.COLORS;
  assert.strictEqual(LogicDefs.currentTheme(), 'dark');
  assert.strictEqual(ref.canvas, '#0b1020');
  assert.strictEqual(ref.wireOn, '#4ade80');
  LogicDefs.setTheme('light');
  assert.strictEqual(LogicDefs.COLORS, ref);
  assert.strictEqual(ref.canvas, '#f8fafc');
  assert.strictEqual(ref.grid, '#cbd5e1');
  assert.strictEqual(LogicDefs.currentTheme(), 'light');
  LogicDefs.setTheme('nope');
  assert.strictEqual(LogicDefs.currentTheme(), 'light');
  LogicDefs.setTheme('dark');
  assert.strictEqual(ref.canvas, '#0b1020');
  for (const th of ['dark', 'light']) {
    for (const k of ['on', 'off', 'stroke', 'fill', 'text', 'accent', 'canvas', 'grid', 'wireOff', 'wireOn', 'glow', 'label', 'family']) {
      assert.ok(LogicDefs.THEMES[th][k] !== undefined, th + '.' + k);
    }
  }
});

test('name prop exists on switch/button/clock/bulb/digit only', () => {
  for (const t of ['switch', 'button', 'clock', 'bulb', 'digit']) {
    const d = LogicDefs.DEFS[t];
    assert.ok(d.props.some(p => p.key === 'name' && p.type === 'text' && p.label === 'Name'), t);
    assert.strictEqual(d.defaults.name, '');
  }
  assert.ok(!LogicDefs.DEFS.and.props.some(p => p.key === 'name'));
});

test('drawComponent never throws in either theme, with names, and balances save/restore', () => {
  for (const th of ['dark', 'light']) {
    LogicDefs.setTheme(th);
    for (const type of TYPES) {
      for (const sigv of [0, 1]) {
        const comp = { id: 'x', type, x: 0, y: 0, props: { name: 'Tag' + type, on: !!sigv, inputs: 3, text: 'Hi' } };
        const pins = LogicDefs.pinsOf(comp);
        const g = recorder();
        LogicDefs.drawComponent(g, comp, {
          ins: pins.inputs.map(() => sigv), outs: pins.outputs.map(() => sigv),
          st: { pressed: !!sigv, q: sigv }, selected: false, time: 1234
        });
        assert.strictEqual(g.__calls.save, g.__calls.restore, th + ' ' + type + ' save/restore');
      }
    }
  }
  LogicDefs.setTheme('dark');
});

test('name tag text is drawn only for named types', () => {
  const draw = (type, name) => {
    const g = recorder();
    LogicDefs.drawComponent(g, { type, props: { name } }, {});
    return g.__calls.text;
  };
  assert.ok(draw('switch', 'Door').includes('Door'));
  assert.ok(draw('bulb', 'Alarm').includes('Alarm'));
  assert.ok(!draw('switch', '').includes(''));
  assert.ok(!draw('and', 'X').includes('X'));
});

test('every DEF has a description; combinational gates have truthTable', () => {
  const comb = ['buffer', 'not', 'and', 'or', 'nand', 'nor', 'xor', 'xnor'];
  for (const type of TYPES) {
    const d = LogicDefs.DEFS[type];
    assert.strictEqual(typeof d.description, 'string', type);
    assert.ok(d.description.length > 20, type);
    assert.strictEqual(d.truthTable === true, comb.includes(type), type);
  }
});

test('theme change does not alter geometry', () => {
  LogicDefs.setTheme('light');
  assert.deepStrictEqual(LogicDefs.sizeOf({ type: 'and', props: {} }), { w: 50, h: 40 });
  LogicDefs.setTheme('dark');
});

test('DEFS shape is complete', () => {
  for (const type of TYPES) {
    const d = LogicDefs.DEFS[type];
    assert.strictEqual(d.type, type);
    assert.strictEqual(typeof d.label, 'string'); assert.ok(Array.isArray(d.props));
    assert.strictEqual(typeof d.eval, 'function'); assert.strictEqual(typeof d.defaults, 'object');
  }
  assert.strictEqual(LogicDefs.DEFS.switch.interactive, 'toggle');
  assert.strictEqual(LogicDefs.DEFS.button.interactive, 'momentary');
  assert.strictEqual(LogicDefs.GRID, 10);
});

console.log(`\n${passed} passed${process.exitCode ? ', with FAILURES' : ''}`);
