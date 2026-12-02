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

// ---------- latches and flip-flops built from gates (symmetry-breaking fallback) ----------
const q2 = (sim, q, qb) => [sim.outValue(q, 0), sim.outValue(qb, 0)];
const stable = (sim, circuit) => { sim.settle(circuit, 500); return !sim.step(circuit); };
const valid = pair => pair[0] !== pair[1];

// NOR latch: Q = NOR(R, Qbar), Qbar = NOR(S, Q). `qbFirst` changes which gate is added first.
function norLatch(b, qbFirst) {
  const S = b.add('switch'), R = b.add('switch');
  let q, qb;
  if (qbFirst) { qb = b.add('nor'); q = b.add('nor'); } else { q = b.add('nor'); qb = b.add('nor'); }
  b.wire(R, 0, q, 0); b.wire(qb, 0, q, 1);
  b.wire(S, 0, qb, 0); b.wire(q, 0, qb, 1);
  return { S, R, q, qb };
}
// Active-low NAND latch: Q = NAND(Sn, Qbar), Qbar = NAND(Rn, Q).
function nandLatch(b) {
  const Sn = b.add('switch'), Rn = b.add('switch'), q = b.add('nand'), qb = b.add('nand');
  b.wire(Sn, 0, q, 0); b.wire(qb, 0, q, 1);
  b.wire(Rn, 0, qb, 0); b.wire(q, 0, qb, 1);
  return { Sn, Rn, q, qb };
}
// Classic master-slave JK from NAND + NOT. Q/Qbar feed the master's 3-input NANDs;
// the slave sees the inverted clock, so Q changes only when CLK falls.
function msJK(b) {
  const J = b.add('switch'), K = b.add('switch'), CLK = b.add('switch');
  const m1 = b.add('nand', { inputs: 3 }), m2 = b.add('nand', { inputs: 3 });
  const mq = b.add('nand'), mqb = b.add('nand'), inv = b.add('not');
  const s1 = b.add('nand'), s2 = b.add('nand'), q = b.add('nand'), qb = b.add('nand');
  b.wire(J, 0, m1, 0); b.wire(CLK, 0, m1, 1); b.wire(qb, 0, m1, 2);
  b.wire(K, 0, m2, 0); b.wire(CLK, 0, m2, 1); b.wire(q, 0, m2, 2);
  b.wire(m1, 0, mq, 0); b.wire(mqb, 0, mq, 1);
  b.wire(m2, 0, mqb, 0); b.wire(mq, 0, mqb, 1);
  b.wire(CLK, 0, inv, 0);
  b.wire(mq, 0, s1, 0); b.wire(inv, 0, s1, 1);
  b.wire(mqb, 0, s2, 0); b.wire(inv, 0, s2, 1);
  b.wire(s1, 0, q, 0); b.wire(qb, 0, q, 1);
  b.wire(s2, 0, qb, 0); b.wire(q, 0, qb, 1);
  return { J, K, CLK, q, qb };
}

test('NOR SR latch from gates settles at power-on with Q != Qbar', () => {
  for (const qbFirst of [false, true]) {
    const b = builder(), sim = LogicSim.create(LogicDefs), L = norLatch(b, qbFirst);
    assert.ok(stable(sim, b.circuit), 'power-on must settle (qbFirst=' + qbFirst + ')');
    assert.ok(valid(q2(sim, L.q, L.qb)), 'Q != Qbar at power-on: ' + q2(sim, L.q, L.qb));
    assert.strictEqual(sim.settle(b.circuit, 500), false, 'a second settle changes nothing');
  }
});

test('NOR SR latch from gates: set / hold / reset / hold / set / hold', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs), L = norLatch(b);
  assert.ok(stable(sim, b.circuit));
  const seq = [[{ S: 1 }, [1, 0]], [{ S: 0 }, [1, 0]], [{ R: 1 }, [0, 1]], [{ R: 0 }, [0, 1]], [{ S: 1 }, [1, 0]], [{ S: 0 }, [1, 0]]];
  for (const [set, want] of seq) {
    for (const k of Object.keys(set)) b.set(L[k], { on: !!set[k] });
    assert.ok(stable(sim, b.circuit), JSON.stringify(set));
    assert.deepStrictEqual(q2(sim, L.q, L.qb), want, JSON.stringify(set));
  }
});

test('NAND (active-low) SR latch from gates: idle 1/1, set, hold, reset, hold', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs), L = nandLatch(b);
  assert.ok(stable(sim, b.circuit));
  assert.deepStrictEqual(q2(sim, L.q, L.qb), [1, 1], 'Sn = Rn = 0 is the forbidden both-on state');
  b.set(L.Sn, { on: true }); b.set(L.Rn, { on: true });
  assert.ok(stable(sim, b.circuit), 'release to idle must settle');
  assert.ok(valid(q2(sim, L.q, L.qb)), 'idle after power-on: Q != Qbar');
  const seq = [[{ Sn: 0 }, [1, 0]], [{ Sn: 1 }, [1, 0]], [{ Rn: 0 }, [0, 1]], [{ Rn: 1 }, [0, 1]], [{ Sn: 0 }, [1, 0]], [{ Sn: 1 }, [1, 0]]];
  for (const [set, want] of seq) {
    for (const k of Object.keys(set)) b.set(L[k], { on: !!set[k] });
    assert.ok(stable(sim, b.circuit), JSON.stringify(set));
    assert.deepStrictEqual(q2(sim, L.q, L.qb), want, JSON.stringify(set));
  }
});

test('simultaneous release of S and R lands in a valid state (NOR and NAND)', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs), L = norLatch(b);
  b.set(L.S, { on: true }); b.set(L.R, { on: true });
  assert.ok(stable(sim, b.circuit));
  assert.deepStrictEqual(q2(sim, L.q, L.qb), [0, 0], 'S = R = 1 drives both NOR outputs low');
  b.set(L.S, { on: false }); b.set(L.R, { on: false });
  assert.ok(stable(sim, b.circuit), 'NOR: must settle after simultaneous release');
  assert.ok(valid(q2(sim, L.q, L.qb)), 'NOR: Q != Qbar');

  const b2 = builder(), sim2 = LogicSim.create(LogicDefs), N = nandLatch(b2);
  b2.set(N.Sn, { on: true }); b2.set(N.Rn, { on: true }); assert.ok(stable(sim2, b2.circuit));
  b2.set(N.Sn, { on: false }); b2.set(N.Rn, { on: false }); assert.ok(stable(sim2, b2.circuit));
  assert.deepStrictEqual(q2(sim2, N.q, N.qb), [1, 1]);
  b2.set(N.Sn, { on: true }); b2.set(N.Rn, { on: true });
  assert.ok(stable(sim2, b2.circuit), 'NAND: must settle after simultaneous release');
  assert.ok(valid(q2(sim2, N.q, N.qb)), 'NAND: Q != Qbar');
});

test('gated D latch from 4 NANDs: Q follows D while EN = 1, holds while EN = 0', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const D = b.add('switch'), EN = b.add('switch');
  const sn = b.add('nand'), rn = b.add('nand'), q = b.add('nand'), qb = b.add('nand');
  b.wire(D, 0, sn, 0); b.wire(EN, 0, sn, 1);
  b.wire(sn, 0, rn, 0); b.wire(EN, 0, rn, 1);
  b.wire(sn, 0, q, 0); b.wire(qb, 0, q, 1);
  b.wire(rn, 0, qb, 0); b.wire(q, 0, qb, 1);
  assert.ok(stable(sim, b.circuit)); assert.ok(valid(q2(sim, q, qb)), 'power-on valid');
  const seq = [[{ EN: 1 }, 0], [{ D: 1 }, 1], [{ D: 0 }, 0], [{ D: 1 }, 1], [{ EN: 0 }, 1], [{ D: 0 }, 1],
    [{ EN: 1 }, 0], [{ EN: 0 }, 0], [{ D: 1 }, 0], [{ EN: 1 }, 1]];
  const ids = { D, EN };
  for (const [set, want] of seq) {
    for (const k of Object.keys(set)) b.set(ids[k], { on: !!set[k] });
    assert.ok(stable(sim, b.circuit), JSON.stringify(set));
    assert.deepStrictEqual(q2(sim, q, qb), [want, 1 - want], JSON.stringify(set));
  }
});

test('3-NOT ring keeps oscillating across settle calls and never hangs', () => {
  for (const max of [50, 100, 101, 500]) {
    const b = builder(), sim = LogicSim.create(LogicDefs);
    const n = [b.add('not'), b.add('not'), b.add('not')];
    for (let i = 0; i < 3; i++) b.wire(n[i], 0, n[(i + 1) % 3], 0);
    const t0 = Date.now(), trace = [];
    for (let k = 0; k < 12; k++) {
      assert.strictEqual(sim.settle(b.circuit, max), true, 'still changing');
      trace.push(n.map(id => sim.outValue(id, 0)).join(''));
    }
    assert.ok(Date.now() - t0 < 1000);
    for (let k = 1; k < trace.length; k++) assert.notStrictEqual(trace[k], trace[k - 1], `max=${max}: outputs change every call: ${trace}`);
    assert.strictEqual(sim.step(b.circuit), true, 'step() still reports change');
  }
});

test('NOT fed back to itself changes on every settle call too', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const n = b.add('not'); b.wire(n, 0, n, 0);
  let last = null;
  for (let k = 0; k < 6; k++) { sim.settle(b.circuit); const v = sim.outValue(n, 0); assert.notStrictEqual(v, last); last = v; }
});

test('determinism: same circuit and inputs give an identical trace', () => {
  const run = () => {
    const b = builder(), sim = LogicSim.create(LogicDefs), L = norLatch(b), N = nandLatch(b), F = msJK(b);
    const r = [b.add('not'), b.add('not'), b.add('not')];
    for (let i = 0; i < 3; i++) b.wire(r[i], 0, r[(i + 1) % 3], 0);
    const trace = [];
    const snap = () => trace.push(b.circuit.components.map(c => (sim.out.get(c.id) || []).join('')).join('|'));
    sim.settle(b.circuit); snap();
    const plan = [[L.S, 1], [L.S, 0], [N.Rn, 1], [N.Sn, 1], [F.J, 1], [F.K, 1], [F.CLK, 1], [F.CLK, 0], [L.R, 1], [L.S, 1], [L.R, 0], [F.CLK, 1], [F.CLK, 0]];
    for (const [id, v] of plan) { b.set(id, { on: !!v }); sim.settle(b.circuit); snap(); }
    return trace;
  };
  const a = run(), c = run();
  assert.deepStrictEqual(a, c);
  assert.ok(new Set(a).size > 5, 'the trace actually changes');
});

test('master-slave JK from NAND/NOT: hold, set, reset, toggle once per CLK pulse', () => {
  const b = builder(), sim = LogicSim.create(LogicDefs), F = msJK(b);
  const Q = () => q2(sim, F.q, F.qb);
  const settleOk = what => assert.ok(stable(sim, b.circuit), what + ' must settle');
  settleOk('power-on');
  assert.ok(valid(Q()), 'power-on Q != Qbar');
  // One pulse: CLK on, then off. Q must not move while CLK rises or stays high.
  const pulse = what => {
    const before = Q();
    b.set(F.CLK, { on: true }); settleOk(what + ' CLK up');
    assert.deepStrictEqual(Q(), before, what + ': Q must not change on CLK rise (master-slave)');
    sim.settle(b.circuit); sim.settle(b.circuit);
    assert.deepStrictEqual(Q(), before, what + ': Q holds while CLK stays high (no race-around)');
    b.set(F.CLK, { on: false }); settleOk(what + ' CLK down');
    assert.ok(valid(Q()), what + ': Q != Qbar');
    return Q()[0];
  };
  const start = Q()[0];
  assert.strictEqual(pulse('hold'), start, 'J=K=0 holds');
  b.set(F.J, { on: true });
  assert.strictEqual(pulse('set'), 1); assert.strictEqual(pulse('set again'), 1);
  b.set(F.J, { on: false }); b.set(F.K, { on: true });
  assert.strictEqual(pulse('reset'), 0); assert.strictEqual(pulse('reset again'), 0);
  b.set(F.K, { on: false });
  assert.strictEqual(pulse('hold 0'), 0);
  b.set(F.J, { on: true }); b.set(F.K, { on: true });
  assert.strictEqual(pulse('toggle 1'), 1);
  assert.strictEqual(pulse('toggle 2'), 0);
  assert.strictEqual(pulse('toggle 3'), 1);
  // J/K changing while CLK is low does nothing
  b.set(F.J, { on: false }); settleOk('J change'); assert.strictEqual(Q()[0], 1);
});

test('level-triggered JK (no master-slave) with J=K=1 and CLK high races around: no settle, no hang', () => {
  // AND gates steer a NOR latch: Q = NOR(K.CLK.Q, Qbar), Qbar = NOR(J.CLK.Qbar, Q).
  // With J=K=CLK=1 this has no stable state at all, so no update order can settle it.
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const J = b.add('switch'), K = b.add('switch'), CLK = b.add('switch');
  const ga = b.add('and', { inputs: 3 }), gb = b.add('and', { inputs: 3 }), q = b.add('nor'), qb = b.add('nor');
  b.wire(J, 0, ga, 0); b.wire(CLK, 0, ga, 1); b.wire(qb, 0, ga, 2);
  b.wire(K, 0, gb, 0); b.wire(CLK, 0, gb, 1); b.wire(q, 0, gb, 2);
  b.wire(gb, 0, q, 0); b.wire(qb, 0, q, 1);
  b.wire(ga, 0, qb, 0); b.wire(q, 0, qb, 1);
  assert.ok(stable(sim, b.circuit), 'power-on with CLK low is fine');
  b.set(J, { on: true }); b.set(K, { on: true }); b.set(CLK, { on: true });
  const t0 = Date.now();
  assert.strictEqual(stable(sim, b.circuit), false, 'race-around: never settles while CLK is high');
  const seen = new Set();
  for (let k = 0; k < 6; k++) { sim.settle(b.circuit); seen.add(q2(sim, q, qb).join('')); }
  assert.ok(seen.size > 1, 'Q keeps changing');
  assert.ok(Date.now() - t0 < 1000, 'no hang');
  b.set(CLK, { on: false });
  assert.ok(stable(sim, b.circuit), 'drops back to a stable state when CLK goes low');
  assert.ok(valid(q2(sim, q, qb)));

  // The 4-NAND textbook version is no better: it either races or locks into Q = Qbar = 1.
  const b2 = builder(), s2 = LogicSim.create(LogicDefs);
  const J2 = b2.add('switch'), K2 = b2.add('switch'), C2 = b2.add('switch');
  const n1 = b2.add('nand', { inputs: 3 }), n2 = b2.add('nand', { inputs: 3 }), q3 = b2.add('nand'), qb3 = b2.add('nand');
  b2.wire(J2, 0, n1, 0); b2.wire(C2, 0, n1, 1); b2.wire(qb3, 0, n1, 2);
  b2.wire(K2, 0, n2, 0); b2.wire(C2, 0, n2, 1); b2.wire(q3, 0, n2, 2);
  b2.wire(n1, 0, q3, 0); b2.wire(qb3, 0, q3, 1); b2.wire(n2, 0, qb3, 0); b2.wire(q3, 0, qb3, 1);
  stable(s2, b2.circuit);
  b2.set(J2, { on: true }); b2.set(K2, { on: true }); b2.set(C2, { on: true });
  const ok2 = stable(s2, b2.circuit);
  assert.ok(!ok2 || !valid(q2(s2, q3, qb3)), '4-NAND level JK is not a working flip-flop with J=K=CLK=1');
});

test('relax mode never makes a false clock edge: shift register next to an oscillator', () => {
  // A free-running NOT loop stops the circuit from settling, and the clock reaches
  // the flip-flops through 20 buffers (longer than K unit-delay steps), so the
  // clock edge arrives while relax (in-place, in-order) passes are running. If flip-flops were
  // evaluated in place, f1 would capture D and f2 would capture f1's NEW value in
  // the same pass (the bit would race through the register).
  const b = builder(), sim = LogicSim.create(LogicDefs);
  const osc = b.add('not'); b.wire(osc, 0, osc, 0);
  const D = b.add('switch'), C = b.add('switch');
  let clk = C;
  for (let i = 0; i < 20; i++) { const buf = b.add('buffer'); b.wire(clk, 0, buf, 0); clk = buf; }
  const f1 = b.add('dff'), f2 = b.add('dff'), f3 = b.add('dff');
  b.wire(D, 0, f1, 0); b.wire(f1, 0, f2, 0); b.wire(f2, 0, f3, 0);
  for (const f of [f1, f2, f3]) b.wire(clk, 0, f, 1);
  const bits = () => [f1, f2, f3].map(f => sim.outValue(f, 0)).join('');
  sim.settle(b.circuit);
  assert.strictEqual(bits(), '000');
  b.set(D, { on: true }); sim.settle(b.circuit); sim.settle(b.circuit);
  assert.strictEqual(bits(), '000', 'D alone does nothing, however long the oscillator runs');
  const tick = () => { b.set(C, { on: true }); sim.settle(b.circuit); sim.settle(b.circuit); b.set(C, { on: false }); sim.settle(b.circuit); sim.settle(b.circuit); };
  tick(); assert.strictEqual(bits(), '100', 'one edge moves the bit exactly one stage');
  b.set(D, { on: false });
  tick(); assert.strictEqual(bits(), '010');
  tick(); assert.strictEqual(bits(), '001');
  tick(); assert.strictEqual(bits(), '000');
});

test('relax mode holds flip-flops: a T flip-flop clocked by a resolving latch toggles at most once', () => {
  // tff clocked by Q of a NOR latch released from S = R = 1 (the symmetric case).
  const b = builder(), sim = LogicSim.create(LogicDefs), L = norLatch(b);
  const hi = b.add('high'), t = b.add('tff');
  b.wire(hi, 0, t, 0); b.wire(L.q, 0, t, 1);
  b.set(L.S, { on: true }); b.set(L.R, { on: true });
  assert.ok(stable(sim, b.circuit));
  // count every toggle of the tff by wrapping its eval for this test only
  const def = LogicDefs.DEFS.tff, orig = def.eval;
  let toggles = 0;
  def.eval = function (ins, comp, st) { const q0 = st.q; const r = orig.apply(this, arguments); if (q0 !== undefined && st.q !== q0) toggles++; return r; };
  try {
    b.set(L.S, { on: false }); b.set(L.R, { on: false });
    assert.ok(stable(sim, b.circuit), 'settles');
    assert.ok(valid(q2(sim, L.q, L.qb)));
    sim.settle(b.circuit); sim.settle(b.circuit);
  } finally { def.eval = orig; }
  // Pure unit-delay stepping would wiggle the latch on every step (dozens of
  // edges). Now: at most the one wiggle before the 2-cycle is spotted.
  assert.ok(toggles <= 1, 'tff toggled ' + toggles + ' times');
});

// ---------- components API ----------
const TYPES = Object.keys(LogicDefs.DEFS);

test('categories cover every type exactly once', () => {
  const listed = [].concat(...LogicDefs.CATEGORIES.map(c => c.types)).sort();
  // 'ic' (custom chips) has its own "My Chips" palette section, one entry per saved chip
  assert.deepStrictEqual(listed, TYPES.filter(t => t !== 'ic').sort());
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
