'use strict';
// Custom chips (integrated circuits): a saved circuit used as one part.
const assert = require('assert');
const LD = require('../src/components.js');
const LS = require('../src/sim.js');
const LC = require('../src/challenges.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name); console.log(e.stack); process.exitCode = 1; }
}

const sw = (id, name, y, x) => ({ id, type: 'switch', x: x || 0, y, props: { on: false, name } });
const bulb = (id, name, y) => ({ id, type: 'bulb', x: 300, y, props: { name } });
const gate = (id, type, x, y) => ({ id, type, x, y, props: { inputs: 2 } });
const chip = (id, chipId, y) => ({ id, type: 'ic', x: 100, y: y || 0, props: { chip: chipId } });
const W = (id, a, ap, b, bp) => ({ id, from: { c: a, p: ap }, to: { c: b, p: bp } });
const rows = (circuit) => LC.truthTable(circuit, LD, LS).rows.map((r) => r.in.join('') + '>' + r.out.join('')).join(' ');

// Half adder: A, B -> SUM (xor), CARRY (and)
LD.setChip({ id: 'ha', name: 'Half Adder', color: '#22c55e', circuit: {
  components: [sw('a', 'A', 0), sw('b', 'B', 60), gate('x', 'xor', 100, 0), gate('n', 'and', 100, 60), bulb('s', 'SUM', 0), bulb('c', 'CARRY', 60)],
  wires: [W('1', 'a', 0, 'x', 0), W('2', 'b', 0, 'x', 1), W('3', 'a', 0, 'n', 0), W('4', 'b', 0, 'n', 1), W('5', 'x', 0, 's', 0), W('6', 'n', 0, 'c', 0)] } });

test('chip pins come from switches (inputs) and bulbs (outputs), top to bottom, with their names', () => {
  const io = LD.chipIO(LD.CHIPS.ha);
  assert.deepStrictEqual(io.inputs.map((p) => p.name), ['A', 'B']);
  assert.deepStrictEqual(io.outputs.map((p) => p.name), ['SUM', 'CARRY']);
  const p = LD.pinsOf(chip('u', 'ha'));
  assert.strictEqual(p.inputs.length, 2); assert.strictEqual(p.outputs.length, 2);
  const s = LD.sizeOf(chip('u', 'ha'));
  for (const q of [...p.inputs, ...p.outputs]) { assert.ok(q.x % 10 === 0 && q.y % 10 === 0); assert.ok(q.y > 0 && q.y < s.h); }
  assert.ok(p.outputs.every((q) => q.x === s.w + 10));
});

test('unnamed pins get IN1.. / OUT1.. names; a missing chip has no pins', () => {
  LD.setChip({ id: 'anon', name: 'Anon', circuit: { components: [sw('a', '', 0), bulb('b', '', 0)], wires: [W('1', 'a', 0, 'b', 0)] } });
  const io = LD.chipIO(LD.CHIPS.anon);
  assert.deepStrictEqual([io.inputs[0].name, io.outputs[0].name], ['IN1', 'OUT1']);
  const p = LD.pinsOf(chip('u', 'nope'));
  assert.deepStrictEqual([p.inputs.length, p.outputs.length], [0, 0]);
  assert.deepStrictEqual(LD.DEFS.ic.eval([], chip('u', 'nope'), {}, 0), []);
});

const haOuter = () => ({
  components: [sw('A', 'A', 0), sw('B', 'B', 60), chip('U', 'ha'), bulb('S', 'S', 0), bulb('C', 'C', 60)],
  wires: [W('1', 'A', 0, 'U', 0), W('2', 'B', 0, 'U', 1), W('3', 'U', 0, 'S', 0), W('4', 'U', 1, 'C', 0)] });

test('a placed chip behaves like the circuit inside it', () => {
  assert.strictEqual(rows(haOuter()), '00>00 01>10 10>10 11>01');
});

test('chips can contain chips (full adder from two half adders)', () => {
  LD.setChip({ id: 'fa', name: 'Full Adder', circuit: {
    components: [sw('a', 'A', 0), sw('b', 'B', 40), sw('ci', 'Cin', 80), chip('h1', 'ha', 0), { ...chip('h2', 'ha', 40), x: 200 }, gate('o', 'or', 300, 80), bulb('s', 'S', 0), bulb('co', 'Cout', 80)],
    wires: [W('1', 'a', 0, 'h1', 0), W('2', 'b', 0, 'h1', 1), W('3', 'h1', 0, 'h2', 0), W('4', 'ci', 0, 'h2', 1), W('5', 'h2', 0, 's', 0), W('6', 'h1', 1, 'o', 0), W('7', 'h2', 1, 'o', 1), W('8', 'o', 0, 'co', 0)] } });
  const outer = { components: [sw('A', 'A', 0), sw('B', 'B', 40), sw('C', 'C', 80), chip('F', 'fa'), bulb('S', 'S', 0), bulb('K', 'K', 40)],
    wires: [W('1', 'A', 0, 'F', 0), W('2', 'B', 0, 'F', 1), W('3', 'C', 0, 'F', 2), W('4', 'F', 0, 'S', 0), W('5', 'F', 1, 'K', 0)] };
  assert.strictEqual(rows(outer), '000>00 001>10 010>10 011>01 100>10 101>01 110>01 111>11');
  assert.deepStrictEqual(Object.keys(LD.chipsUsedBy(outer)).sort(), ['fa', 'ha']);
});

test('a chip counts as all the gates inside it', () => {
  assert.strictEqual(LC.countGates(haOuter(), LD), 2);
});

test('memory chips: each copy remembers on its own, and is held in relax passes', () => {
  LD.setChip({ id: 'sr', name: 'Latch', circuit: {
    components: [sw('s', 'S', 0), sw('r', 'R', 60), { id: 'n1', type: 'nor', x: 100, y: 0, props: {} }, { id: 'n2', type: 'nor', x: 100, y: 60, props: {} }, bulb('q', 'Q', 0)],
    wires: [W('1', 's', 0, 'n2', 0), W('2', 'r', 0, 'n1', 0), W('3', 'n2', 0, 'n1', 1), W('4', 'n1', 0, 'n2', 1), W('5', 'n1', 0, 'q', 0)] } });
  assert.strictEqual(LD.chipStateful(LD.CHIPS.sr), true);
  assert.strictEqual(LD.chipStateful(LD.CHIPS.ha), false);
  const c = { components: [sw('S', 'S', 0), sw('R', 'R', 60), sw('S2', 'S2', 200), chip('L', 'sr'), chip('L2', 'sr', 200), bulb('Q', 'Q', 0), bulb('Q2', 'Q2', 200)],
    wires: [W('1', 'S', 0, 'L', 0), W('2', 'R', 0, 'L', 1), W('3', 'L', 0, 'Q', 0), W('4', 'S2', 0, 'L2', 0), W('5', 'L2', 0, 'Q2', 0)] };
  const sim = LS.create(LD), q = (id) => sim.ins.get(id)[0], set = (id, v) => { c.components.find((x) => x.id === id).props.on = v; sim.settle(c); };
  sim.settle(c);
  set('R', true); set('R', false); assert.strictEqual(q('Q'), 0);
  set('S2', true); set('S2', false); assert.strictEqual(q('Q2'), 1);
  assert.strictEqual(q('Q'), 0, 'setting copy 2 must not touch copy 1');
  set('S', true); set('S', false); assert.strictEqual(q('Q'), 1);
  set('R', true); set('R', false); assert.strictEqual(q('Q'), 0);
  assert.strictEqual(q('Q2'), 1);
});

test('a chip with a flip-flop counts clock edges once per real edge', () => {
  LD.setChip({ id: 'tog', name: 'Toggle', circuit: {
    components: [sw('k', 'CLK', 0), { id: 'h', type: 'high', x: 0, y: 60, props: {} }, { id: 't', type: 'tff', x: 100, y: 0, props: {} }, bulb('q', 'Q', 0)],
    wires: [W('1', 'h', 0, 't', 0), W('2', 'k', 0, 't', 1), W('3', 't', 0, 'q', 0)] } });
  const c = { components: [sw('K', 'K', 0), chip('T', 'tog'), bulb('Q', 'Q', 0)], wires: [W('1', 'K', 0, 'T', 0), W('2', 'T', 0, 'Q', 0)] };
  const sim = LS.create(LD), seen = [];
  sim.settle(c);
  for (let i = 0; i < 4; i++) {
    c.components[0].props.on = true; sim.settle(c); seen.push(sim.ins.get('Q')[0]);
    c.components[0].props.on = false; sim.settle(c);
  }
  assert.deepStrictEqual(seen, [1, 0, 1, 0]);
});

test('a chip that reaches itself does not hang', () => {
  LD.setChip({ id: 'loop', name: 'Loop', circuit: { components: [sw('a', 'A', 0), chip('self', 'loop'), bulb('b', 'B', 0)],
    wires: [W('1', 'a', 0, 'self', 0), W('2', 'self', 0, 'b', 0)] } });
  const c = { components: [sw('A', 'A', 0), chip('U', 'loop'), bulb('B', 'B', 0)], wires: [W('1', 'A', 0, 'U', 0), W('2', 'U', 0, 'B', 0)] };
  const sim = LS.create(LD);
  sim.settle(c);
  assert.strictEqual(LD.chipStateful(LD.CHIPS.loop), true);
  LD.removeChip('loop');
});

test('a restricted challenge rejects chips', () => {
  const ch = LC.list.find((x) => x.allowed);
  const res = LC.check(ch, haOuter(), LD, LS);
  assert.ok(res.disallowed.includes('ic'));
});

console.log(`\n${passed} passed${process.exitCode ? ', with FAILURES' : ''}`);
