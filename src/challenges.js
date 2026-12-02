(function (root) {
  'use strict';

  var FALLBACK_GATES = {
    buffer: 1, not: 1, and: 1, or: 1, nand: 1, nor: 1, xor: 1, xnor: 1,
    dff: 1, tff: 1, jkff: 1, srlatch: 1
  };
  var MAX_INPUTS = 6;
  var MAX_STEPS = 500;

  // ---------- helpers ----------
  function isGateType(type, LogicDefs) {
    var d = LogicDefs && LogicDefs.DEFS && LogicDefs.DEFS[type];
    if (d) return d.category === 'Gates' || d.category === 'Flip-Flops' || d.category === 'Chips';
    return !!FALLBACK_GATES[type];
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function nameOf(comp) { return comp.props && comp.props.name != null ? String(comp.props.name).trim() : ''; }
  function isInput(c) { return c.type === 'switch' || c.type === 'button'; }
  function byPosition(a, b) { return (a.y - b.y) || (a.x - b.x); }

  // A custom chip counts as all the gates inside it, so packing gates into a
  // chip never earns extra stars.
  function countGates(circuit, LogicDefs, depth) {
    var LD = LogicDefs || root.LogicDefs, n = 0, comps = (circuit && circuit.components) || [];
    for (var i = 0; i < comps.length; i++) {
      if (comps[i].type === 'ic') {
        var def = LD && LD.chipOf ? LD.chipOf(comps[i]) : null;
        if (def && (depth || 0) < 12) n += countGates(def.circuit, LD, (depth || 0) + 1);
      } else if (isGateType(comps[i].type, LD)) n++;
    }
    return n;
  }

  // Set one input component (switch or button) in a cloned circuit + fresh sim.
  function drive(comp, sim, value) {
    if (comp.type === 'button') sim.stateOf(comp.id).pressed = !!value;
    else comp.props = Object.assign({}, comp.props, { on: !!value });
  }

  // Settle a circuit; returns false if it keeps changing (oscillates).
  function settleStable(sim, circuit) {
    sim.settle(circuit, MAX_STEPS);
    return !sim.step(circuit);
  }

  function bulbValue(sim, id) {
    var ins = sim.ins.get(id);
    return ins && ins[0] ? 1 : 0;
  }
  function digitValue(sim, id) {
    var ins = sim.ins.get(id) || [], v = 0;
    for (var i = 0; i < 4; i++) if (ins[i]) v |= (1 << i);
    return v;
  }

  // ---------- check ----------
  function check(challenge, circuit, LogicDefs, LogicSim) {
    var comps = (circuit && circuit.components) || [];
    var inComps = {}, outComps = {}, missing = [], i, k;

    for (i = 0; i < challenge.inputs.length; i++) inComps[challenge.inputs[i]] = [];
    for (i = 0; i < challenge.outputs.length; i++) outComps[challenge.outputs[i]] = null;
    comps.forEach(function (c) {
      var nm = norm(nameOf(c));
      if (!nm) return;
      if (isInput(c)) {
        challenge.inputs.forEach(function (n) { if (norm(n) === nm) inComps[n].push(c.id); });
      } else if (c.type === 'bulb') {
        challenge.outputs.forEach(function (n) { if (norm(n) === nm && !outComps[n]) outComps[n] = c.id; });
      }
    });
    challenge.inputs.forEach(function (n) { if (!inComps[n].length) missing.push(n); });
    challenge.outputs.forEach(function (n) { if (!outComps[n]) missing.push(n); });

    var disallowed = [], gateCount = countGates(circuit, LogicDefs);
    if (challenge.allowed) {
      comps.forEach(function (c) {
        if (isGateType(c.type, LogicDefs) && challenge.allowed.indexOf(c.type) < 0 && disallowed.indexOf(c.type) < 0) disallowed.push(c.type);
      });
    }

    var rows = [];
    if (!missing.length && challenge.kind === 'sequential') {
      rows = runSteps(challenge, circuit, inComps, outComps, LogicDefs, LogicSim);
    } else if (!missing.length) {
      var nIn = challenge.inputs.length;
      for (var m = 0; m < (1 << nIn); m++) {
        var inp = {};
        for (i = 0; i < nIn; i++) inp[challenge.inputs[i]] = (m >> (nIn - 1 - i)) & 1;
        var work = clone(circuit), sim = LogicSim.create(LogicDefs);
        challenge.inputs.forEach(function (n) {
          inComps[n].forEach(function (id) {
            drive(work.components.filter(function (c) { return c.id === id; })[0], sim, inp[n]);
          });
        });
        var stable = settleStable(sim, work);
        var exp = challenge.expected(inp), got = {}, ok = stable;
        for (k = 0; k < challenge.outputs.length; k++) {
          var on = challenge.outputs[k];
          got[on] = bulbValue(sim, outComps[on]);
          if (got[on] !== exp[on]) ok = false;
        }
        rows.push({ inputs: inp, expected: exp, got: got, ok: ok });
      }
    }

    var pass = !missing.length && !disallowed.length && rows.length > 0 && rows.every(function (r) { return r.ok; });
    var stars = 0;
    if (pass) stars = gateCount <= challenge.stars[3] ? 3 : gateCount <= challenge.stars[2] ? 2 : 1;
    return { pass: pass, missing: missing, disallowed: disallowed, rows: rows, gateCount: gateCount, stars: stars };
  }

  // Sequential challenge: ONE sim for all steps, so the circuit keeps its memory.
  // All inputs start at 0 and the circuit settles at power-on (no row). Each step
  // changes only the inputs it lists, settles, then reads every bulb. A step may
  // list only some outputs in `expect`; `differ: ['Q', 'Qn']` additionally asks
  // that those two outputs are opposite (used where the value is not fixed, e.g.
  // straight after power-on). A step that does not settle is wrong.
  function runSteps(challenge, circuit, inComps, outComps, LogicDefs, LogicSim) {
    var work = clone(circuit), sim = LogicSim.create(LogicDefs), byId = {}, state = {}, rows = [];
    work.components.forEach(function (c) { byId[c.id] = c; });
    challenge.inputs.forEach(function (n) { state[n] = 0; });
    function apply() {
      challenge.inputs.forEach(function (n) {
        inComps[n].forEach(function (id) { drive(byId[id], sim, state[n]); });
      });
    }
    apply();
    settleStable(sim, work);
    challenge.steps.forEach(function (st, idx) {
      Object.keys(st.set || {}).forEach(function (n) { if (n in state) state[n] = st.set[n] ? 1 : 0; });
      apply();
      var ok = settleStable(sim, work), got = {}, expected = {};
      challenge.outputs.forEach(function (o) { got[o] = bulbValue(sim, outComps[o]); });
      Object.keys(st.expect || {}).forEach(function (o) {
        expected[o] = st.expect[o] ? 1 : 0;
        if (got[o] !== expected[o]) ok = false;
      });
      if (st.differ && got[st.differ[0]] === got[st.differ[1]]) ok = false;
      rows.push({ step: idx + 1, label: st.label, inputs: clone(state), expected: expected, got: got, ok: ok });
    });
    return rows;
  }

  // ---------- truth table ----------
  function hex(v) { return v.toString(16).toUpperCase(); }

  function truthTable(circuit, LogicDefs, LogicSim) {
    var comps = (circuit && circuit.components) || [];
    var ins = comps.filter(isInput).sort(byPosition);
    var bulbs = comps.filter(function (c) { return c.type === 'bulb'; }).sort(byPosition);
    var digits = comps.filter(function (c) { return c.type === 'digit'; }).sort(byPosition);

    if (!ins.length) return { error: 'Add at least one switch or button to see a truth table.' };
    if (!bulbs.length && !digits.length) return { error: 'Add at least one light bulb or hex digit to see a truth table.' };
    if (ins.length > MAX_INPUTS) return { error: 'Too many inputs (max ' + MAX_INPUTS + ')' };

    var inNames = ins.map(function (c, i) { return nameOf(c) || 'S' + (i + 1); });
    var outNames = bulbs.map(function (c, i) { return nameOf(c) || 'L' + (i + 1); })
      .concat(digits.map(function (c) { return nameOf(c) || 'Digit'; }));

    var rows = [], n = ins.length;
    for (var m = 0; m < (1 << n); m++) {
      var bits = [], work = clone(circuit), sim = LogicSim.create(LogicDefs), i;
      for (i = 0; i < n; i++) {
        var b = (m >> (n - 1 - i)) & 1;
        bits.push(b);
        drive(work.components.filter(function (c) { return c.id === ins[i].id; })[0], sim, b);
      }
      settleStable(sim, work);
      var out = bulbs.map(function (c) { return bulbValue(sim, c.id); })
        .concat(digits.map(function (c) { return hex(digitValue(sim, c.id)); }));
      rows.push({ in: bits, out: out });
    }
    return { inputs: inNames, outputs: outNames, rows: rows };
  }

  // ---------- challenge list ----------
  // Starter: named switches on the left, named bulbs on the right, a title label.
  function starter(title, inputs, outputs) {
    var comps = [], n = 0;
    function add(type, x, y, props) { comps.push({ id: 'c' + (++n), type: type, x: x, y: y, props: props }); }
    add('label', 40, 20, { text: title, fontSize: 18 });
    inputs.forEach(function (nm, i) { add('switch', 40, 80 + i * 80, { name: nm, on: false }); });
    var y0 = 80 + (inputs.length - outputs.length) * 40;
    outputs.forEach(function (nm, i) { add('bulb', 560, y0 + i * 80, { name: nm }); });
    return { components: comps, wires: [] };
  }

  function ch(o) {
    o.starter = starter(o.title, o.inputs, o.outputs);
    return o;
  }

  var list = [
    ch({ id: 'copy-cat', title: 'Copy cat', emoji: '🐱', level: 1,
      story: 'The lamp should copy whatever the switch does, like a cat copying your every move.',
      goal: 'Make light X match switch A: on when A is on, off when A is off.',
      hint: 'You may not need any gates at all. Can a wire go straight from the switch to the bulb?',
      inputs: ['A'], outputs: ['X'],
      expected: function (i) { return { X: i.A }; },
      stars: { 3: 0, 2: 1 } }),
    ch({ id: 'opposite-day', title: 'Opposite day', emoji: '🙃', level: 1,
      story: 'It is opposite day at school, so the night-light is on only when the switch is off!',
      goal: 'Make X the opposite of A: on when A is off, off when A is on.',
      hint: 'Which gate flips a signal upside down?',
      inputs: ['A'], outputs: ['X'],
      expected: function (i) { return { X: 1 - i.A }; },
      stars: { 3: 1, 2: 2 } }),
    ch({ id: 'two-keys', title: 'Two keys', emoji: '🔑', level: 1,
      story: 'The treasure chest only opens when both pirates turn their keys at the same time.',
      goal: 'Make X turn on only when A and B are both on.',
      hint: 'Think "A and B". There is a gate with almost exactly that name.',
      inputs: ['A', 'B'], outputs: ['X'],
      expected: function (i) { return { X: i.A & i.B }; },
      stars: { 3: 1, 2: 2 } }),
    ch({ id: 'either-door', title: 'Either door', emoji: '🚪', level: 1,
      story: 'The school hall has two doors, and the bell rings when either one is opened.',
      goal: 'Make X turn on when A is on, when B is on, or when both are on.',
      hint: 'You want the light on if at least one input is on.',
      inputs: ['A', 'B'], outputs: ['X'],
      expected: function (i) { return { X: i.A | i.B }; },
      stars: { 3: 1, 2: 2 } }),
    ch({ id: 'hallway-light', title: 'Hallway light', emoji: '🔦', level: 2,
      story: 'There is a switch at each end of the hallway, and flipping either one should toggle the light.',
      goal: 'Make X turn on when exactly one of A and B is on (not both, not neither).',
      hint: 'There is one special gate for "one or the other, but not both". If you cannot find it, build it from AND, OR and NOT.',
      inputs: ['A', 'B'], outputs: ['X'],
      expected: function (i) { return { X: i.A ^ i.B }; },
      stars: { 3: 1, 2: 5 } }),
    ch({ id: 'nand-builder', title: 'Build a NAND', emoji: '🧱', level: 2,
      story: 'The gate shop ran out of NAND gates! Make one yourself from the parts you have left.',
      goal: 'Using only AND and NOT gates, make X turn off only when A and B are both on.',
      hint: 'NAND means "NOT AND". Chain two gates together.',
      inputs: ['A', 'B'], outputs: ['X'],
      allowed: ['and', 'not'],
      expected: function (i) { return { X: 1 - (i.A & i.B) }; },
      stars: { 3: 2, 2: 3 } }),
    ch({ id: 'alarm', title: 'Alarm', emoji: '🚨', level: 2,
      story: 'The museum alarm needs the master key A, plus either of the two guard keys B or C.',
      goal: 'Make X turn on when A is on and at least one of B or C is on.',
      hint: 'Solve "B or C" first, then combine that result with A.',
      inputs: ['A', 'B', 'C'], outputs: ['X'],
      expected: function (i) { return { X: i.A & (i.B | i.C) }; },
      stars: { 3: 2, 2: 4 } }),
    ch({ id: 'majority-vote', title: 'Majority vote', emoji: '🗳️', level: 2,
      story: 'Three friends vote on pizza toppings, and the pizza gets made when at least two say yes.',
      goal: 'Make X turn on when at least two of A, B and C are on.',
      hint: 'Two voters agree if A and B, or A and C, or B and C are both on. Can you combine those?',
      inputs: ['A', 'B', 'C'], outputs: ['X'],
      expected: function (i) { return { X: (i.A + i.B + i.C) >= 2 ? 1 : 0 }; },
      stars: { 3: 4, 2: 6 } }),
    ch({ id: 'not-from-nand', title: 'NOT from NAND', emoji: '🪄', level: 2,
      story: 'A wizard only has NAND gates in her spell book, but she still needs to flip a signal.',
      goal: 'Using only NAND gates, make X the opposite of A.',
      hint: 'What does a NAND gate do when both of its inputs are the same signal?',
      inputs: ['A'], outputs: ['X'],
      allowed: ['nand'],
      expected: function (i) { return { X: 1 - i.A }; },
      stars: { 3: 1, 2: 2 } }),
    ch({ id: 'xor-from-nand', title: 'XOR from NAND', emoji: '🧩', level: 3,
      story: 'NAND gates are so powerful that a robot can build every other gate out of them alone.',
      goal: 'Using only NAND gates, make X turn on when exactly one of A and B is on.',
      hint: 'Start with NAND(A, B), then use that result as a helper input in two more NAND gates.',
      inputs: ['A', 'B'], outputs: ['X'],
      allowed: ['nand'],
      expected: function (i) { return { X: i.A ^ i.B }; },
      stars: { 3: 4, 2: 6 } }),
    ch({ id: 'half-adder', title: 'Half adder', emoji: '➕', level: 3,
      story: 'Computers add by turning on tiny lights. Build the smallest adder: 1 + 1 = 10 in binary!',
      goal: 'Add A and B. Sum is the ones digit and Carry is the twos digit of A + B.',
      hint: 'Sum is on when exactly one input is on. Carry is on only when both are on.',
      inputs: ['A', 'B'], outputs: ['Sum', 'Carry'],
      expected: function (i) { return { Sum: i.A ^ i.B, Carry: i.A & i.B }; },
      stars: { 3: 2, 2: 6 } }),
    ch({ id: 'multiplexer', title: '2-to-1 multiplexer', emoji: '🔀', level: 3,
      story: 'A TV remote picks which channel to show. Sel chooses whether A or B reaches the screen.',
      goal: 'Make X copy A when Sel is off, and copy B when Sel is on.',
      hint: 'Block each input with an AND gate, so only the chosen one gets through, then merge them with OR. You will need Sel and its opposite.',
      inputs: ['A', 'B', 'Sel'], outputs: ['X'],
      expected: function (i) { return { X: i.Sel ? i.B : i.A }; },
      stars: { 3: 4, 2: 6 } }),
    ch({ id: 'equality', title: 'Equality checker', emoji: '🟰', level: 3,
      story: 'Two secret codes, each with two bits, must match exactly before the vault opens.',
      goal: 'Make Same turn on when A1 A0 is exactly equal to B1 B0.',
      hint: 'First check each pair of bits for a match (A1 with B1, A0 with B0), then require both checks to pass.',
      inputs: ['A1', 'A0', 'B1', 'B0'], outputs: ['Same'],
      expected: function (i) { return { Same: (i.A1 === i.B1 && i.A0 === i.B0) ? 1 : 0 }; },
      stars: { 3: 3, 2: 6 } }),
    ch({ id: 'full-adder', title: 'Full adder', emoji: '🏆', level: 3,
      story: 'The grand finale: add three bits at once, the building block of every calculator.',
      goal: 'Add A + B + Cin. Sum is the ones digit and Cout is the twos digit of the total.',
      hint: 'Two half adders and one OR gate will do it. Pass the first Sum into the second half adder along with Cin.',
      inputs: ['A', 'B', 'Cin'], outputs: ['Sum', 'Cout'],
      expected: function (i) { var t = i.A + i.B + i.Cin; return { Sum: t & 1, Cout: t >> 1 }; },
      stars: { 3: 5, 2: 8 } }),

    // ---------- memory: sequential challenges (steps run in order, state carries over) ----------
    ch({ id: 'sr-latch-nor', kind: 'sequential', title: 'Memory from NOR gates', emoji: '🧠', level: 3,
      story: 'Computers remember things using loops of gates. Two NOR gates that feed each other can remember one bit, like a light that stays on after you let go of the button.',
      goal: 'Using only NOR gates, build an SR latch. S (set) turns Q on, R (reset) turns Q off, and when both are off Q must remember. Qn is always the opposite of Q.',
      hint: 'Use two NOR gates. Gate 1 takes R and the output of gate 2, and it drives Q. Gate 2 takes S and the output of gate 1, and it drives Qn. The crossed wires make the memory.',
      inputs: ['S', 'R'], outputs: ['Q', 'Qn'],
      allowed: ['nor'],
      steps: [
        { label: 'Power on (Q and Qn opposite)', set: {}, differ: ['Q', 'Qn'] },
        { label: 'Set', set: { S: 1 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Hold (remember 1)', set: { S: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Reset', set: { R: 1 }, expect: { Q: 0, Qn: 1 } },
        { label: 'Hold (remember 0)', set: { R: 0 }, expect: { Q: 0, Qn: 1 } },
        { label: 'Set again', set: { S: 1 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Hold (remember 1)', set: { S: 0 }, expect: { Q: 1, Qn: 0 } }
      ],
      stars: { 3: 2, 2: 3 } }),
    ch({ id: 'sr-latch-nand', kind: 'sequential', title: 'Memory from NAND gates', emoji: '🔁', level: 3,
      story: 'This memory works upside down: its buttons are "active low", so an input does its job when it is OFF. Both inputs sit at 1 when nobody is touching them.',
      goal: 'Using only NAND gates, build an active-low SR latch. Turning Sn off sets Q to 1, turning Rn off resets Q to 0, and with both on Q remembers. Qn is the opposite of Q.',
      hint: 'It is the NOR latch again, with NAND gates. Gate 1 takes Sn and the output of gate 2, and it drives Q. Gate 2 takes Rn and the output of gate 1, and it drives Qn.',
      inputs: ['Sn', 'Rn'], outputs: ['Q', 'Qn'],
      allowed: ['nand'],
      steps: [
        { label: 'Idle: both inputs on', set: { Sn: 1, Rn: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Set (Sn off)', set: { Sn: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Hold (remember 1)', set: { Sn: 1 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Reset (Rn off)', set: { Rn: 0 }, expect: { Q: 0, Qn: 1 } },
        { label: 'Hold (remember 0)', set: { Rn: 1 }, expect: { Q: 0, Qn: 1 } },
        { label: 'Set again', set: { Sn: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Hold (remember 1)', set: { Sn: 1 }, expect: { Q: 1, Qn: 0 } }
      ],
      stars: { 3: 2, 2: 3 } }),
    ch({ id: 'gated-d-latch', kind: 'sequential', title: 'Gated D latch', emoji: '🚪', level: 3,
      story: 'A latch with a door: while the door (EN) is open, Q copies the data D. Close the door and Q keeps the last value, whatever D does next.',
      goal: 'Make Q follow D while EN is on, and hold its value while EN is off.',
      hint: 'Start from an SR latch. Let EN and D make "set", and EN and NOT D make "reset". With NAND gates: NAND(D, EN) is an active-low set, and NAND(that, EN) is an active-low reset.',
      inputs: ['D', 'EN'], outputs: ['Q'],
      allowed: ['nand', 'not', 'and', 'or', 'nor'],
      steps: [
        { label: 'Open the door, D = 0', set: { EN: 1 }, expect: { Q: 0 } },
        { label: 'D = 1: Q follows', set: { D: 1 }, expect: { Q: 1 } },
        { label: 'D = 0: Q follows', set: { D: 0 }, expect: { Q: 0 } },
        { label: 'D = 1: Q follows', set: { D: 1 }, expect: { Q: 1 } },
        { label: 'Close the door', set: { EN: 0 }, expect: { Q: 1 } },
        { label: 'D = 0: Q holds', set: { D: 0 }, expect: { Q: 1 } },
        { label: 'Open the door', set: { EN: 1 }, expect: { Q: 0 } },
        { label: 'Close the door', set: { EN: 0 }, expect: { Q: 0 } },
        { label: 'D = 1: Q holds', set: { D: 1 }, expect: { Q: 0 } }
      ],
      stars: { 3: 4, 2: 5 } }),
    ch({ id: 'jk-flip-flop', kind: 'sequential', title: 'JK flip-flop', emoji: '🎛️', level: 3,
      story: 'The boss level! A JK flip-flop only changes on a clock pulse. J sets, K resets, and both together make it flip. A master latch listens while CLK is on, then a slave latch copies it when CLK goes off.',
      goal: 'Using only NAND and NOT gates, build a master-slave JK flip-flop. Each clock pulse (CLK on, then off) changes Q at most once: J=1 sets Q, K=1 resets Q, J=K=1 flips Q, and J=K=0 keeps it. Q must not change while CLK stays still.',
      hint: 'Master: two 3-input NANDs (J, CLK, Qn) and (K, CLK, Q) feed a NAND latch. Slave: a NOT makes "CLK off", two NANDs pass the master\'s outputs only then, into a second NAND latch that drives Q and Qn.',
      inputs: ['J', 'K', 'CLK'], outputs: ['Q', 'Qn'],
      allowed: ['nand', 'not'],
      steps: [
        { label: 'Power on (Q and Qn opposite)', set: {}, differ: ['Q', 'Qn'] },
        { label: 'J = 1 (get ready to set)', set: { J: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Clock ↑', set: { CLK: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Clock ↓: set', set: { CLK: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'J = 0 (hold)', set: { J: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Clock ↑', set: { CLK: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Clock ↓: hold', set: { CLK: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'K = 1 (get ready to reset)', set: { K: 1 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Clock ↑', set: { CLK: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Clock ↓: reset', set: { CLK: 0 }, expect: { Q: 0, Qn: 1 } },
        { label: 'J = 1, K = 1 (get ready to flip)', set: { J: 1 }, expect: { Q: 0, Qn: 1 } },
        { label: 'Clock ↑', set: { CLK: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Clock ↓: flip', set: { CLK: 0 }, expect: { Q: 1, Qn: 0 } },
        { label: 'Clock ↑', set: { CLK: 1 }, differ: ['Q', 'Qn'] },
        { label: 'Clock ↓: flip back', set: { CLK: 0 }, expect: { Q: 0, Qn: 1 } }
      ],
      stars: { 3: 9, 2: 11 } })
  ];

  var LogicChallenges = { list: list, check: check, truthTable: truthTable, countGates: countGates };
  if (typeof module !== 'undefined' && module.exports) module.exports = LogicChallenges;
  else root.LogicChallenges = LogicChallenges;
})(typeof window !== 'undefined' ? window : globalThis);
