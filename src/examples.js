(function (root) {
  'use strict';

  // Tiny helper so each example reads like a wiring diagram.
  function builder() {
    var comps = [], wires = [];
    return {
      add: function (type, x, y, props) {
        var id = 'c' + (comps.length + 1);
        comps.push({ id: id, type: type, x: x, y: y, props: Object.assign({}, props) });
        return id;
      },
      wire: function (from, fp, to, tp) {
        wires.push({ id: 'w' + (wires.length + 1), from: { c: from, p: fp }, to: { c: to, p: tp } });
      },
      circuit: function () { return { components: comps, wires: wires }; }
    };
  }
  function title(b, text) { return b.add('label', 40, 20, { text: text, fontSize: 18 }); }
  function note(b, y, text) { return b.add('label', 40, y, { text: text, fontSize: 12 }); }
  function sw(b, x, y, name) { return b.add('switch', x, y, { name: name, on: false }); }
  function bulb(b, x, y, name, color) {
    var p = { name: name };
    if (color) p.color = color;
    return b.add('bulb', x, y, p);
  }

  // ---------- 1. Light switch ----------
  function lightSwitch() {
    var b = builder();
    title(b, 'Light switch');
    var s = sw(b, 60, 100, 'Switch');
    var l = bulb(b, 220, 100, 'Light');
    b.wire(s, 0, l, 0);
    note(b, 180, 'Click the switch to turn the light on and off.');
    return b.circuit();
  }

  // ---------- 2. Logic gate showcase ----------
  function gateShowcase() {
    var b = builder();
    title(b, 'Logic gates side by side');
    var a = sw(b, 60, 150, 'A'), s = sw(b, 60, 250, 'B');
    var defs = [['and', 'A AND B', 80], ['or', 'A OR B', 160], ['xor', 'A XOR B', 240], ['nand', 'A NAND B', 320]];
    defs.forEach(function (d) {
      var g = b.add(d[0], 220, d[2], {});
      var l = bulb(b, 380, d[2], d[1]);
      b.wire(a, 0, g, 0); b.wire(s, 0, g, 1); b.wire(g, 0, l, 0);
    });
    note(b, 400, 'AND: both on.  OR: at least one on.\nXOR: exactly one on.  NAND: the opposite of AND.');
    return b.circuit();
  }

  // ---------- 3. Half adder ----------
  function halfAdder() {
    var b = builder();
    title(b, 'Half adder: adds two 1-bit numbers');
    var a = sw(b, 60, 100, 'A'), s = sw(b, 60, 200, 'B');
    var x = b.add('xor', 220, 100, {}), n = b.add('and', 220, 200, {});
    var sum = bulb(b, 380, 100, 'Sum'), carry = bulb(b, 380, 200, 'Carry', '#fb923c');
    b.wire(a, 0, x, 0); b.wire(s, 0, x, 1);
    b.wire(a, 0, n, 0); b.wire(s, 0, n, 1);
    b.wire(x, 0, sum, 0); b.wire(n, 0, carry, 0);
    note(b, 290, 'Sum is XOR (1 when exactly one input is on).\nCarry is AND (1 + 1 = 10 in binary, so carry the 1).');
    return b.circuit();
  }

  // ---------- 4. Full adder ----------
  function fullAdder() {
    var b = builder();
    title(b, 'Full adder: A + B + carry-in');
    var a = sw(b, 40, 100, 'A'), s = sw(b, 40, 180, 'B'), cin = sw(b, 40, 300, 'Cin');
    var x1 = b.add('xor', 200, 100, {}), a1 = b.add('and', 200, 200, {});
    var x2 = b.add('xor', 360, 100, {}), a2 = b.add('and', 360, 260, {});
    var o = b.add('or', 520, 230, {});
    var sum = bulb(b, 680, 100, 'Sum'), cout = bulb(b, 680, 230, 'Cout', '#fb923c');
    b.wire(a, 0, x1, 0); b.wire(s, 0, x1, 1);
    b.wire(a, 0, a1, 0); b.wire(s, 0, a1, 1);
    b.wire(x1, 0, x2, 0); b.wire(cin, 0, x2, 1);
    b.wire(x1, 0, a2, 0); b.wire(cin, 0, a2, 1);
    b.wire(a1, 0, o, 0); b.wire(a2, 0, o, 1);
    b.wire(x2, 0, sum, 0); b.wire(o, 0, cout, 0);
    note(b, 370, 'Two half adders and an OR gate. The OR passes on a carry from either half adder.');
    return b.circuit();
  }

  // ---------- 5. Memory latch ----------
  // Two cross-coupled NOR gates. The simulator breaks the power-on tie the way
  // real gates do (the gate added first is a hair faster), so no tricks are needed.
  // The Q-bar gate is added first, so the latch wakes up calm at Q = 0.
  function memoryLatch() {
    var b = builder();
    title(b, 'Memory latch: it remembers!');
    var reset = b.add('button', 40, 100, { name: 'Reset' });
    var set = b.add('button', 40, 260, { name: 'Set' });
    var g2 = b.add('nor', 200, 250, {});
    var g1 = b.add('nor', 200, 90, {});
    var q = bulb(b, 360, 90, 'Q'), qb = bulb(b, 360, 250, 'Q-bar', '#fb923c');
    b.wire(reset, 0, g1, 0); b.wire(g2, 0, g1, 1);
    b.wire(set, 0, g2, 0); b.wire(g1, 0, g2, 1);
    b.wire(g1, 0, q, 0); b.wire(g2, 0, qb, 0);
    note(b, 340, 'Press Set and Q lights up and STAYS lit. Press Reset to turn it off again.\nEach NOR gate feeds the other, and that loop is what remembers the bit.');
    return b.circuit();
  }

  // ---------- 5b. Gated D latch ----------
  // NAND(D, EN) is an active-low "set"; NAND(that, EN) is an active-low "reset".
  function gatedDLatch() {
    var b = builder();
    title(b, 'Gated D latch: a memory with a door');
    var d = sw(b, 40, 100, 'D'), en = sw(b, 40, 260, 'EN');
    var sn = b.add('nand', 180, 90, {}), rn = b.add('nand', 180, 250, {});
    var q = b.add('nand', 340, 90, {}), qb = b.add('nand', 340, 250, {});
    var lq = bulb(b, 480, 90, 'Q'), lqb = bulb(b, 480, 250, 'Q̅', '#fb923c');
    b.wire(d, 0, sn, 0); b.wire(en, 0, sn, 1);
    b.wire(sn, 0, rn, 0); b.wire(en, 0, rn, 1);
    b.wire(sn, 0, q, 0); b.wire(qb, 0, q, 1);
    b.wire(rn, 0, qb, 0); b.wire(q, 0, qb, 1);
    b.wire(q, 0, lq, 0); b.wire(qb, 0, lqb, 0);
    note(b, 340, 'While EN is on, the door is open and Q copies D.\nTurn EN off and the door shuts: Q keeps its value, whatever D does.\nThe two NAND gates on the right are a memory latch; the two on the left are the door.');
    return b.circuit();
  }

  // ---------- 5c. Master-slave JK flip-flop from NAND gates ----------
  function jkMasterSlave() {
    var b = builder();
    title(b, 'JK flip-flop built from NAND gates');
    var j = sw(b, 40, 90, 'J'), clk = sw(b, 40, 200, 'CLK'), k = sw(b, 40, 310, 'K');
    var m1 = b.add('nand', 160, 80, { inputs: 3 }), m2 = b.add('nand', 160, 290, { inputs: 3 });
    var mq = b.add('nand', 300, 90, {}), mqb = b.add('nand', 300, 300, {});
    var inv = b.add('not', 300, 190, {});
    var s1 = b.add('nand', 440, 90, {}), s2 = b.add('nand', 440, 300, {});
    var q = b.add('nand', 580, 90, {}), qb = b.add('nand', 580, 300, {});
    var lq = bulb(b, 720, 90, 'Q'), lqb = bulb(b, 720, 300, 'Q̅', '#fb923c');
    b.add('label', 160, 200, { text: 'Master', fontSize: 14 });
    b.add('label', 500, 200, { text: 'Slave', fontSize: 14 });
    // master: listens to J and K (and the fed-back Q, Q-bar) while CLK is on
    b.wire(j, 0, m1, 0); b.wire(clk, 0, m1, 1); b.wire(qb, 0, m1, 2);
    b.wire(k, 0, m2, 0); b.wire(clk, 0, m2, 1); b.wire(q, 0, m2, 2);
    b.wire(m1, 0, mq, 0); b.wire(mqb, 0, mq, 1);
    b.wire(m2, 0, mqb, 0); b.wire(mq, 0, mqb, 1);
    // slave: copies the master while CLK is off
    b.wire(clk, 0, inv, 0);
    b.wire(mq, 0, s1, 0); b.wire(inv, 0, s1, 1);
    b.wire(mqb, 0, s2, 0); b.wire(inv, 0, s2, 1);
    b.wire(s1, 0, q, 0); b.wire(qb, 0, q, 1);
    b.wire(s2, 0, qb, 0); b.wire(q, 0, qb, 1);
    b.wire(q, 0, lq, 0); b.wire(qb, 0, lqb, 0);
    note(b, 400, 'Master (left): while CLK is on, it listens to J and K. The slave ignores it.\nSlave (right): when CLK goes off, it copies the master to Q and the master stops listening.\nSo Q changes once per clock pulse: J sets, K resets, J and K together flip, neither keeps.');
    return b.circuit();
  }

  // ---------- 6. 4-bit counter ----------
  // Each T flip-flop toggles on a rising clock edge. Using Q-bar (output 1) as the
  // next clock makes a stage tick exactly when the stage before it falls 1 -> 0,
  // which is a binary carry, so the count goes UP. The Buffer delays "high" by one
  // step so the flip-flops don't see a false tick at power-on.
  function counter4() {
    var b = builder();
    title(b, '4-bit binary counter (0 to 15)');
    var hi = b.add('high', 40, 80, {});
    var buf = b.add('buffer', 140, 70, {});
    b.wire(hi, 0, buf, 0);
    var clk = b.add('clock', 40, 180, { name: 'Clock', period: 1000 });
    var digit = b.add('digit', 860, 150, { name: 'Count' });
    var names = ['Bit 1', 'Bit 2', 'Bit 4', 'Bit 8'], prev = null;
    for (var i = 0; i < 4; i++) {
      var x = 200 + 160 * i;
      var t = b.add('tff', x, 160, {});
      b.wire(buf, 0, t, 0);
      if (i === 0) b.wire(clk, 0, t, 1); else b.wire(prev, 1, t, 1);
      var l = bulb(b, x + 90, 280, names[i]);
      b.wire(t, 0, l, 0);
      b.wire(t, 0, digit, i);
      prev = t;
    }
    note(b, 380, 'Every stage flips when the one before it falls from 1 to 0 (we use its Q-bar output), just like carrying in binary.\nWatch the hex digit count 0, 1, 2 ... F. The Buffer delays "high" for one step so everything starts at 0.');
    return b.circuit();
  }

  // ---------- 7. 2-to-1 multiplexer ----------
  function mux() {
    var b = builder();
    title(b, 'Multiplexer: Sel picks A or B');
    var a = sw(b, 40, 100, 'A'), s = sw(b, 40, 200, 'B'), sel = sw(b, 40, 320, 'Sel');
    var inv = b.add('not', 180, 320, {});
    var a1 = b.add('and', 340, 100, {}), a2 = b.add('and', 340, 200, {});
    var o = b.add('or', 500, 150, {});
    var out = bulb(b, 640, 150, 'Out');
    b.wire(sel, 0, inv, 0);
    b.wire(a, 0, a1, 0); b.wire(inv, 0, a1, 1);
    b.wire(s, 0, a2, 0); b.wire(sel, 0, a2, 1);
    b.wire(a1, 0, o, 0); b.wire(a2, 0, o, 1);
    b.wire(o, 0, out, 0);
    note(b, 400, 'Sel off: Out copies A.  Sel on: Out copies B.');
    return b.circuit();
  }

  // ---------- 8. Blinky ----------
  function blinky() {
    var b = builder();
    title(b, 'Blinky: two lights take turns');
    var clk = b.add('clock', 40, 120, { name: 'Clock', period: 1000 });
    var l1 = bulb(b, 240, 80, 'Light 1');
    var inv = b.add('not', 200, 200, {});
    var l2 = bulb(b, 340, 200, 'Light 2', '#fb923c');
    b.wire(clk, 0, l1, 0); b.wire(clk, 0, inv, 0); b.wire(inv, 0, l2, 0);
    note(b, 280, 'The clock ticks on and off. The NOT gate flips it, so when Light 1 is on, Light 2 is off.');
    return b.circuit();
  }

  // ---------- 9. 2-bit equality comparator ----------
  function comparator() {
    var b = builder();
    title(b, '2-bit equality checker');
    var a1 = sw(b, 40, 100, 'A1'), b1 = sw(b, 40, 180, 'B1');
    var a0 = sw(b, 40, 260, 'A0'), b0 = sw(b, 40, 340, 'B0');
    var e1 = b.add('xnor', 200, 120, {}), e0 = b.add('xnor', 200, 260, {});
    var and = b.add('and', 360, 190, {});
    var same = bulb(b, 500, 190, 'Same');
    b.wire(a1, 0, e1, 0); b.wire(b1, 0, e1, 1);
    b.wire(a0, 0, e0, 0); b.wire(b0, 0, e0, 1);
    b.wire(e1, 0, and, 0); b.wire(e0, 0, and, 1);
    b.wire(and, 0, same, 0);
    note(b, 410, 'XNOR is 1 when two bits match. Both pairs must match, so we AND the results.');
    return b.circuit();
  }

  var LogicExamples = [
    { id: 'light-switch', title: 'Light switch', emoji: '💡', level: 'Beginner',
      description: 'The simplest circuit: a switch turns a light on and off.', circuit: lightSwitch() },
    { id: 'gate-showcase', title: 'Logic gate showcase', emoji: '🚪', level: 'Beginner',
      description: 'Two switches feed AND, OR, XOR and NAND so you can compare them side by side.', circuit: gateShowcase() },
    { id: 'blinky', title: 'Blinky', emoji: '✨', level: 'Beginner',
      description: 'A clock drives two lights that blink in turns, using a NOT gate.', circuit: blinky() },
    { id: 'half-adder', title: 'Half adder', emoji: '➕', level: 'Intermediate',
      description: 'Add two 1-bit numbers with an XOR for the sum and an AND for the carry.', circuit: halfAdder() },
    { id: 'multiplexer', title: '2-to-1 multiplexer', emoji: '🔀', level: 'Intermediate',
      description: 'A selector switch chooses which of two inputs reaches the output.', circuit: mux() },
    { id: 'equality', title: 'Equality checker', emoji: '🟰', level: 'Intermediate',
      description: 'Compare two 2-bit numbers and light up when they are the same.', circuit: comparator() },
    { id: 'full-adder', title: 'Full adder', emoji: '🧮', level: 'Advanced',
      description: 'Add three bits (A, B and a carry-in) using two half adders and an OR gate.', circuit: fullAdder() },
    { id: 'memory-latch', title: 'Memory latch', emoji: '🧠', level: 'Advanced',
      description: 'Two cross-coupled NOR gates remember one bit: press Set to store 1 and Reset to clear it.', circuit: memoryLatch() },
    { id: 'gated-d-latch', title: 'Gated D latch', emoji: '🚪', level: 'Advanced',
      description: 'Four NAND gates make a memory with a door: Q copies D while EN is on and holds it when EN is off.', circuit: gatedDLatch() },
    { id: 'jk-master-slave', title: 'JK flip-flop from NAND gates', emoji: '🎛️', level: 'Advanced',
      description: 'A master latch and a slave latch built from NAND gates make a JK flip-flop that changes once per clock pulse.', circuit: jkMasterSlave() },
    { id: 'counter-4bit', title: '4-bit binary counter', emoji: '🔢', level: 'Advanced',
      description: 'A clock ripples through four T flip-flops to count from 0 to F on a hex display.', circuit: counter4() }
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = LogicExamples;
  else root.LogicExamples = LogicExamples;
})(typeof window !== 'undefined' ? window : globalThis);
