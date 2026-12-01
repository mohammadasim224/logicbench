'use strict';
const assert = require('assert');
const LogicDefs = require('../src/components.js');
const LogicSim = require('../src/sim.js');
const LogicExamples = require('../src/examples.js');
const LogicChallenges = require('../src/challenges.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name); console.log(e.stack); process.exitCode = 1; }
}
const clone = o => JSON.parse(JSON.stringify(o));

console.log('LogicBench content tests');

// ---------- example harness ----------
function load(id) {
  const ex = LogicExamples.find(e => e.id === id);
  assert.ok(ex, 'missing example ' + id);
  const circuit = clone(ex.circuit), sim = LogicSim.create(LogicDefs);
  const idOf = {};
  circuit.components.forEach(c => { if (c.props && c.props.name) idOf[c.props.name] = c.id; });
  const h = {
    circuit, sim, idOf,
    comp: name => circuit.components.find(c => c.id === idOf[name]),
    set(name, v) { h.comp(name).props.on = !!v; },
    press(name, v) { sim.stateOf(idOf[name]).pressed = !!v; },
    settle() { sim.settle(circuit, 500); assert.strictEqual(sim.step(circuit), false, 'circuit did not settle'); },
    bulb(name) { return sim.ins.get(idOf[name])[0]; },
    digit(name) { const a = sim.ins.get(idOf[name]); return a[0] | (a[1] << 1) | (a[2] << 2) | (a[3] << 3); }
  };
  return h;
}
function eachInput(names, fn) {
  const n = names.length;
  for (let m = 0; m < (1 << n); m++) {
    const v = {};
    names.forEach((nm, i) => { v[nm] = (m >> (n - 1 - i)) & 1; });
    fn(v);
  }
}

// ---------- structural checks on every example ----------
test('examples: list shape', () => {
  assert.ok(LogicExamples.length >= 8);
  const ids = new Set();
  for (const e of LogicExamples) {
    assert.ok(!ids.has(e.id), 'duplicate id ' + e.id); ids.add(e.id);
    assert.ok(e.title && e.emoji && e.description, e.id);
    assert.ok(['Beginner', 'Intermediate', 'Advanced'].includes(e.level), e.id);
  }
});

for (const ex of LogicExamples) {
  test('example "' + ex.id + '": valid structure, grid, no overlaps', () => {
    const c = ex.circuit, byId = new Map();
    for (const comp of c.components) {
      assert.ok(!byId.has(comp.id), 'duplicate component id ' + comp.id);
      byId.set(comp.id, comp);
      assert.ok(LogicDefs.DEFS[comp.type], 'unknown type ' + comp.type);
      assert.strictEqual(comp.x % LogicDefs.GRID, 0, comp.id + ' x off grid');
      assert.strictEqual(comp.y % LogicDefs.GRID, 0, comp.id + ' y off grid');
      if (comp.type === 'switch' || comp.type === 'bulb' || comp.type === 'button' || comp.type === 'clock' || comp.type === 'digit') {
        assert.ok(comp.props && comp.props.name, comp.id + ' (' + comp.type + ') needs a name');
      }
    }
    assert.ok(c.components.some(x => x.type === 'label'), 'needs a title label');
    const driven = new Set(), wids = new Set();
    for (const w of c.wires) {
      assert.ok(!wids.has(w.id), 'duplicate wire id'); wids.add(w.id);
      const f = byId.get(w.from.c), t = byId.get(w.to.c);
      assert.ok(f && t, 'wire ' + w.id + ' references missing component');
      assert.ok(w.from.p >= 0 && w.from.p < LogicDefs.pinsOf(f).outputs.length, 'bad output pin on ' + w.id);
      assert.ok(w.to.p >= 0 && w.to.p < LogicDefs.pinsOf(t).inputs.length, 'bad input pin on ' + w.id);
      const key = w.to.c + ':' + w.to.p;
      assert.ok(!driven.has(key), 'input pin driven twice: ' + key); driven.add(key);
    }
    // bodies must keep a 20px gap (each box inflated by 10) on at least one axis
    const boxes = c.components.map(comp => {
      const s = LogicDefs.sizeOf(comp);
      return { id: comp.id, x1: comp.x - 10, y1: comp.y - 10, x2: comp.x + s.w + 10, y2: comp.y + s.h + 10 };
    });
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const overlap = a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
      assert.ok(!overlap, ex.id + ': ' + a.id + ' and ' + b.id + ' are too close or overlap');
    }
  });
}

// ---------- behaviour ----------
test('light switch', () => {
  const h = load('light-switch');
  h.settle(); assert.strictEqual(h.bulb('Light'), 0);
  h.set('Switch', 1); h.settle(); assert.strictEqual(h.bulb('Light'), 1);
});

test('gate showcase: AND/OR/XOR/NAND', () => {
  const h = load('gate-showcase');
  eachInput(['A', 'B'], v => {
    h.set('A', v.A); h.set('B', v.B); h.settle();
    assert.strictEqual(h.bulb('A AND B'), v.A & v.B);
    assert.strictEqual(h.bulb('A OR B'), v.A | v.B);
    assert.strictEqual(h.bulb('A XOR B'), v.A ^ v.B);
    assert.strictEqual(h.bulb('A NAND B'), 1 - (v.A & v.B));
  });
});

test('half adder full table', () => {
  const h = load('half-adder');
  eachInput(['A', 'B'], v => {
    h.set('A', v.A); h.set('B', v.B); h.settle();
    assert.strictEqual(h.bulb('Sum'), v.A ^ v.B);
    assert.strictEqual(h.bulb('Carry'), v.A & v.B);
  });
});

test('full adder full table', () => {
  const h = load('full-adder');
  eachInput(['A', 'B', 'Cin'], v => {
    h.set('A', v.A); h.set('B', v.B); h.set('Cin', v.Cin); h.settle();
    const t = v.A + v.B + v.Cin;
    assert.strictEqual(h.bulb('Sum'), t & 1, JSON.stringify(v));
    assert.strictEqual(h.bulb('Cout'), t >> 1, JSON.stringify(v));
  });
});

test('multiplexer', () => {
  const h = load('multiplexer');
  eachInput(['A', 'B', 'Sel'], v => {
    h.set('A', v.A); h.set('B', v.B); h.set('Sel', v.Sel); h.settle();
    assert.strictEqual(h.bulb('Out'), v.Sel ? v.B : v.A, JSON.stringify(v));
  });
});

test('equality checker', () => {
  const h = load('equality');
  eachInput(['A1', 'A0', 'B1', 'B0'], v => {
    ['A1', 'A0', 'B1', 'B0'].forEach(n => h.set(n, v[n]));
    h.settle();
    assert.strictEqual(h.bulb('Same'), (v.A1 === v.B1 && v.A0 === v.B0) ? 1 : 0, JSON.stringify(v));
  });
});

test('memory latch: starts calm, set / hold / reset', () => {
  const h = load('memory-latch');
  h.sim.settle(h.circuit, 500);
  assert.strictEqual(h.sim.settle(h.circuit, 500), false, 'second settle must be stable');
  const q = () => h.bulb('Q'), qb = () => h.bulb('Q-bar');
  assert.strictEqual(q(), 0); assert.strictEqual(qb(), 1);
  h.press('Set', 1); h.settle();
  assert.strictEqual(q(), 1); assert.strictEqual(qb(), 0);
  h.press('Set', 0); h.settle();
  assert.strictEqual(q(), 1, 'holds 1 after Set released'); assert.strictEqual(qb(), 0);
  h.press('Reset', 1); h.settle();
  assert.strictEqual(q(), 0); assert.strictEqual(qb(), 1);
  h.press('Reset', 0); h.settle();
  assert.strictEqual(q(), 0, 'holds 0 after Reset released'); assert.strictEqual(qb(), 1);
  h.press('Set', 1); h.settle(); h.press('Set', 0); h.settle();
  assert.strictEqual(q(), 1);
});

test('4-bit counter counts UP 0..F and wraps', () => {
  const h = load('counter-4bit');
  const clk = h.comp('Clock'), half = clk.props.period / 2;
  h.sim.time = 0; h.settle();
  assert.strictEqual(h.digit('Count'), 0, 'starts at 0');
  for (let k = 1; k <= 40; k++) {
    h.sim.time = k * half; h.settle();
    const want = Math.ceil(k / 2) % 16;
    assert.strictEqual(h.digit('Count'), want, 'half-period ' + k);
    for (let b = 0; b < 4; b++) assert.strictEqual(h.bulb('Bit ' + (1 << b)), (want >> b) & 1, 'bit lamp ' + (1 << b));
  }
});

test('blinky alternates', () => {
  const h = load('blinky');
  const half = h.comp('Clock').props.period / 2;
  for (let k = 0; k < 8; k++) {
    h.sim.time = k * half; h.settle();
    assert.strictEqual(h.bulb('Light 1'), k % 2);
    assert.strictEqual(h.bulb('Light 2'), 1 - (k % 2));
  }
});

// ---------- challenges ----------
const CH = LogicChallenges;
// Solution builder on top of a clone of the starter.
function solver(challenge) {
  const circuit = clone(challenge.starter);
  let n = 100, w = 0;
  const find = (type, name) => circuit.components.find(c => c.type === type && c.props.name === name).id;
  const S = {
    circuit,
    inp: name => find('switch', name),
    out: name => find('bulb', name),
    gate(type, x, y, props) { const id = 'g' + (++n); circuit.components.push({ id, type, x, y, props: props || {} }); return id; },
    wire(from, fp, to, tp) { circuit.wires.push({ id: 'v' + (++w), from: { c: from, p: fp }, to: { c: to, p: tp } }); }
  };
  return S;
}
const SOLUTIONS = {
  'copy-cat': S => { S.wire(S.inp('A'), 0, S.out('X'), 0); },
  'opposite-day': S => { const g = S.gate('not', 250, 80); S.wire(S.inp('A'), 0, g, 0); S.wire(g, 0, S.out('X'), 0); },
  'two-keys': S => { const g = S.gate('and', 250, 100); S.wire(S.inp('A'), 0, g, 0); S.wire(S.inp('B'), 0, g, 1); S.wire(g, 0, S.out('X'), 0); },
  'either-door': S => { const g = S.gate('or', 250, 100); S.wire(S.inp('A'), 0, g, 0); S.wire(S.inp('B'), 0, g, 1); S.wire(g, 0, S.out('X'), 0); },
  'hallway-light': S => { const g = S.gate('xor', 250, 100); S.wire(S.inp('A'), 0, g, 0); S.wire(S.inp('B'), 0, g, 1); S.wire(g, 0, S.out('X'), 0); },
  'nand-builder': S => {
    const a = S.gate('and', 250, 100), n = S.gate('not', 380, 100);
    S.wire(S.inp('A'), 0, a, 0); S.wire(S.inp('B'), 0, a, 1); S.wire(a, 0, n, 0); S.wire(n, 0, S.out('X'), 0);
  },
  'alarm': S => {
    const o = S.gate('or', 250, 180), a = S.gate('and', 380, 100);
    S.wire(S.inp('B'), 0, o, 0); S.wire(S.inp('C'), 0, o, 1);
    S.wire(S.inp('A'), 0, a, 0); S.wire(o, 0, a, 1); S.wire(a, 0, S.out('X'), 0);
  },
  'majority-vote': S => {
    const A = S.inp('A'), B = S.inp('B'), C = S.inp('C');
    const a1 = S.gate('and', 250, 80), o1 = S.gate('or', 250, 180), a2 = S.gate('and', 380, 180), o2 = S.gate('or', 460, 100);
    S.wire(A, 0, a1, 0); S.wire(B, 0, a1, 1); S.wire(A, 0, o1, 0); S.wire(B, 0, o1, 1);
    S.wire(C, 0, a2, 0); S.wire(o1, 0, a2, 1); S.wire(a1, 0, o2, 0); S.wire(a2, 0, o2, 1); S.wire(o2, 0, S.out('X'), 0);
  },
  'not-from-nand': S => {
    const g = S.gate('nand', 250, 80);
    S.wire(S.inp('A'), 0, g, 0); S.wire(S.inp('A'), 0, g, 1); S.wire(g, 0, S.out('X'), 0);
  },
  'xor-from-nand': S => {
    const A = S.inp('A'), B = S.inp('B');
    const n1 = S.gate('nand', 200, 100), n2 = S.gate('nand', 300, 40), n3 = S.gate('nand', 300, 180), n4 = S.gate('nand', 420, 100);
    S.wire(A, 0, n1, 0); S.wire(B, 0, n1, 1);
    S.wire(A, 0, n2, 0); S.wire(n1, 0, n2, 1);
    S.wire(B, 0, n3, 1); S.wire(n1, 0, n3, 0);
    S.wire(n2, 0, n4, 0); S.wire(n3, 0, n4, 1); S.wire(n4, 0, S.out('X'), 0);
  },
  'half-adder': S => {
    const A = S.inp('A'), B = S.inp('B'), x = S.gate('xor', 250, 80), a = S.gate('and', 250, 180);
    S.wire(A, 0, x, 0); S.wire(B, 0, x, 1); S.wire(A, 0, a, 0); S.wire(B, 0, a, 1);
    S.wire(x, 0, S.out('Sum'), 0); S.wire(a, 0, S.out('Carry'), 0);
  },
  'multiplexer': S => {
    const A = S.inp('A'), B = S.inp('B'), Sel = S.inp('Sel');
    const n = S.gate('not', 200, 280), a1 = S.gate('and', 320, 80), a2 = S.gate('and', 320, 180), o = S.gate('or', 440, 130);
    S.wire(Sel, 0, n, 0); S.wire(A, 0, a1, 0); S.wire(n, 0, a1, 1);
    S.wire(B, 0, a2, 0); S.wire(Sel, 0, a2, 1); S.wire(a1, 0, o, 0); S.wire(a2, 0, o, 1); S.wire(o, 0, S.out('X'), 0);
  },
  'equality': S => {
    const e1 = S.gate('xnor', 250, 80), e0 = S.gate('xnor', 250, 200), a = S.gate('and', 400, 140);
    S.wire(S.inp('A1'), 0, e1, 0); S.wire(S.inp('B1'), 0, e1, 1);
    S.wire(S.inp('A0'), 0, e0, 0); S.wire(S.inp('B0'), 0, e0, 1);
    S.wire(e1, 0, a, 0); S.wire(e0, 0, a, 1); S.wire(a, 0, S.out('Same'), 0);
  },
  'full-adder': S => {
    const A = S.inp('A'), B = S.inp('B'), C = S.inp('Cin');
    const x1 = S.gate('xor', 200, 80), a1 = S.gate('and', 200, 180), x2 = S.gate('xor', 330, 80),
      a2 = S.gate('and', 330, 200), o = S.gate('or', 450, 200);
    S.wire(A, 0, x1, 0); S.wire(B, 0, x1, 1); S.wire(A, 0, a1, 0); S.wire(B, 0, a1, 1);
    S.wire(x1, 0, x2, 0); S.wire(C, 0, x2, 1); S.wire(x1, 0, a2, 0); S.wire(C, 0, a2, 1);
    S.wire(a1, 0, o, 0); S.wire(a2, 0, o, 1); S.wire(x2, 0, S.out('Sum'), 0); S.wire(o, 0, S.out('Cout'), 0);
  }
};

test('challenges: list shape and progression', () => {
  assert.ok(CH.list.length >= 12);
  const ids = new Set();
  for (const c of CH.list) {
    assert.ok(!ids.has(c.id)); ids.add(c.id);
    for (const k of ['title', 'emoji', 'story', 'goal', 'hint']) assert.ok(typeof c[k] === 'string' && c[k], c.id + '.' + k);
    assert.ok([1, 2, 3].includes(c.level));
    assert.ok(Array.isArray(c.inputs) && c.inputs.length >= 1 && c.inputs.length <= 6);
    assert.ok(Array.isArray(c.outputs) && c.outputs.length >= 1);
    assert.strictEqual(typeof c.expected, 'function');
    assert.ok(c.stars[3] <= c.stars[2]);
    assert.ok(SOLUTIONS[c.id], 'test has no reference solution for ' + c.id);
  }
  const lv = CH.list.map(c => c.level);
  assert.deepStrictEqual(lv, lv.slice().sort());
  assert.strictEqual(CH.list[CH.list.length - 1].id, 'full-adder');
});

for (const c of CH.list) {
  test('challenge "' + c.id + '": starter is clean and grid-aligned', () => {
    const s = c.starter;
    assert.deepStrictEqual(s.wires, []);
    assert.ok(s.components.some(x => x.type === 'label'));
    for (const comp of s.components) {
      assert.ok(['label', 'switch', 'bulb'].includes(comp.type), 'no gates in starter');
      assert.strictEqual(comp.x % 10, 0); assert.strictEqual(comp.y % 10, 0);
      if (comp.type === 'switch') assert.strictEqual(comp.props.on, false);
    }
    assert.deepStrictEqual(s.components.filter(x => x.type === 'switch').map(x => x.props.name), c.inputs);
    assert.deepStrictEqual(s.components.filter(x => x.type === 'bulb').map(x => x.props.name), c.outputs);
    const boxes = s.components.map(comp => { const z = LogicDefs.sizeOf(comp); return { x1: comp.x - 10, y1: comp.y - 10, x2: comp.x + z.w + 10, y2: comp.y + z.h + 10 }; });
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      assert.ok(!(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2), 'starter parts overlap');
    }
  });

  test('challenge "' + c.id + '": reference solution passes (3 stars), empty starter fails', () => {
    const S = solver(c);
    SOLUTIONS[c.id](S);
    const r = CH.check(c, S.circuit, LogicDefs, LogicSim);
    assert.deepStrictEqual(r.missing, []); assert.deepStrictEqual(r.disallowed, []);
    assert.strictEqual(r.rows.length, 1 << c.inputs.length);
    assert.ok(r.rows.every(x => x.ok), JSON.stringify(r.rows.filter(x => !x.ok)));
    assert.strictEqual(r.pass, true);
    assert.ok(r.stars >= 1);
    assert.strictEqual(r.stars, 3, 'reference solution should earn 3 stars');
    assert.strictEqual(r.gateCount, CH.countGates(S.circuit));

    const bad = CH.check(c, clone(c.starter), LogicDefs, LogicSim);
    assert.strictEqual(bad.pass, false); assert.strictEqual(bad.stars, 0);
    assert.deepStrictEqual(bad.missing, []);
  });

  if (c.allowed) {
    test('challenge "' + c.id + '": disallowed gate is reported', () => {
      const S = solver(c);
      SOLUTIONS[c.id](S);
      const bad = ['xor', 'or', 'nor'].find(t => !c.allowed.includes(t));
      S.gate(bad, 600, 400);
      const r = CH.check(c, S.circuit, LogicDefs, LogicSim);
      assert.deepStrictEqual(r.disallowed, [bad]);
      assert.strictEqual(r.pass, false); assert.strictEqual(r.stars, 0);
      assert.ok(r.rows.every(x => x.ok), 'logic itself is still right');
    });
  }
}

test('check: star tiers by gate count', () => {
  const c = CH.list.find(x => x.id === 'two-keys');
  const S = solver(c); SOLUTIONS['two-keys'](S);
  assert.strictEqual(CH.check(c, S.circuit, LogicDefs, LogicSim).stars, 3);
  S.gate('buffer', 600, 400);
  assert.strictEqual(CH.check(c, S.circuit, LogicDefs, LogicSim).stars, 2);
  S.gate('buffer', 600, 460);
  assert.strictEqual(CH.check(c, S.circuit, LogicDefs, LogicSim).stars, 1);
});

test('check: names are case-insensitive and trimmed; buttons work as inputs; missing reported', () => {
  const c = CH.list.find(x => x.id === 'copy-cat');
  const S = solver(c); SOLUTIONS['copy-cat'](S);
  const sw = S.circuit.components.find(x => x.type === 'switch');
  sw.props.name = '  a '; S.circuit.components.find(x => x.type === 'bulb').props.name = 'x';
  assert.strictEqual(CH.check(c, S.circuit, LogicDefs, LogicSim).pass, true);
  sw.type = 'button'; delete sw.props.on;
  assert.strictEqual(CH.check(c, S.circuit, LogicDefs, LogicSim).pass, true);
  S.circuit.components = S.circuit.components.filter(x => x.type !== 'bulb');
  const r = CH.check(c, S.circuit, LogicDefs, LogicSim);
  assert.deepStrictEqual(r.missing, ['X']); assert.strictEqual(r.pass, false); assert.strictEqual(r.stars, 0);
});

test('check: oscillating circuit is wrong, not a hang', () => {
  const c = CH.list.find(x => x.id === 'copy-cat');
  const S = solver(c);
  const n = S.gate('not', 250, 80);
  S.wire(n, 0, n, 0); S.wire(n, 0, S.out('X'), 0);
  const t0 = Date.now();
  const r = CH.check(c, S.circuit, LogicDefs, LogicSim);
  assert.ok(Date.now() - t0 < 3000);
  assert.strictEqual(r.pass, false);
  assert.ok(r.rows.some(x => !x.ok));
});

test('check: does not mutate the caller\'s circuit', () => {
  const c = CH.list.find(x => x.id === 'two-keys');
  const S = solver(c); SOLUTIONS['two-keys'](S);
  const before = JSON.stringify(S.circuit);
  CH.check(c, S.circuit, LogicDefs, LogicSim);
  assert.strictEqual(JSON.stringify(S.circuit), before);
});

test('countGates: gates and flip-flops only', () => {
  const circuit = { components: [
    { id: 'a', type: 'switch' }, { id: 'b', type: 'and' }, { id: 'c', type: 'not' },
    { id: 'd', type: 'tff' }, { id: 'e', type: 'bulb' }, { id: 'f', type: 'label' }, { id: 'g', type: 'clock' }
  ], wires: [] };
  assert.strictEqual(CH.countGates(circuit), 3);
  assert.strictEqual(CH.countGates(circuit, LogicDefs), 3);
  assert.strictEqual(CH.countGates({ components: [], wires: [] }), 0);
});

// ---------- truthTable ----------
test('truthTable: half adder example', () => {
  const ex = LogicExamples.find(e => e.id === 'half-adder');
  const t = CH.truthTable(ex.circuit, LogicDefs, LogicSim);
  assert.deepStrictEqual(t.inputs, ['A', 'B']);
  assert.deepStrictEqual(t.outputs, ['Sum', 'Carry']);
  assert.deepStrictEqual(t.rows, [
    { in: [0, 0], out: [0, 0] }, { in: [0, 1], out: [1, 0] },
    { in: [1, 0], out: [1, 0] }, { in: [1, 1], out: [0, 1] }
  ]);
});

test('truthTable: fallback names, ordering by y then x, digits as hex', () => {
  const circuit = { components: [
    { id: 'b', type: 'switch', x: 40, y: 200, props: { on: false } },
    { id: 'a', type: 'switch', x: 40, y: 100, props: { on: false } },
    { id: 'g', type: 'xor', x: 200, y: 100, props: {} },
    { id: 'l', type: 'bulb', x: 400, y: 100, props: {} },
    { id: 'h', type: 'high', x: 200, y: 300, props: {} },
    { id: 'd', type: 'digit', x: 400, y: 200, props: {} }
  ], wires: [
    { id: 'w1', from: { c: 'a', p: 0 }, to: { c: 'g', p: 0 } },
    { id: 'w2', from: { c: 'b', p: 0 }, to: { c: 'g', p: 1 } },
    { id: 'w3', from: { c: 'g', p: 0 }, to: { c: 'l', p: 0 } },
    { id: 'w4', from: { c: 'a', p: 0 }, to: { c: 'd', p: 0 } },
    { id: 'w5', from: { c: 'b', p: 0 }, to: { c: 'd', p: 2 } }
  ] };
  const t = CH.truthTable(circuit, LogicDefs, LogicSim);
  assert.deepStrictEqual(t.inputs, ['S1', 'S2']);
  assert.deepStrictEqual(t.outputs, ['L1', 'Digit']);
  assert.deepStrictEqual(t.rows.map(r => r.out), [[0, '0'], [1, '4'], [1, '1'], [0, '5']]);
});

test('truthTable: errors (too many inputs, none, no outputs)', () => {
  const mk = (n, bulbs) => {
    const comps = [];
    for (let i = 0; i < n; i++) comps.push({ id: 's' + i, type: 'switch', x: 0, y: i * 60, props: {} });
    for (let i = 0; i < bulbs; i++) comps.push({ id: 'l' + i, type: 'bulb', x: 200, y: i * 60, props: {} });
    return { components: comps, wires: [] };
  };
  assert.deepStrictEqual(CH.truthTable(mk(7, 1), LogicDefs, LogicSim), { error: 'Too many inputs (max 6)' });
  assert.strictEqual(CH.truthTable(mk(6, 1), LogicDefs, LogicSim).rows.length, 64);
  assert.ok(typeof CH.truthTable(mk(0, 1), LogicDefs, LogicSim).error === 'string');
  assert.ok(typeof CH.truthTable(mk(2, 0), LogicDefs, LogicSim).error === 'string');
});

console.log('\n' + passed + ' passed');
