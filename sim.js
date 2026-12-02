/*
 * LogicBench simulator
 * ====================
 *
 * Normal mode: synchronous unit-delay (Jacobi) steps.
 *   step() reads every input from the outputs committed by the PREVIOUS step,
 *   evaluates every component, then commits all new outputs at once. Each gate,
 *   and each built-in flip-flop, is one unit of delay. This is what the counter,
 *   edge-triggered flip-flops and propagation-delay demos rely on.
 *
 * The problem: perfectly symmetric feedback.
 *   Two cross-coupled NOR (or NAND) gates that start in the same state (power-on
 *   with S = R = 0, or S and R released at the same moment) flip together every
 *   step and never settle. Real gates never have exactly equal delays, so the
 *   faster one wins and the latch falls into Q = 1 or Q = 0.
 *
 * The fix: settle() falls back to a symmetry-breaking update.
 *   1. Run up to K = JACOBI_STEPS (16) ordinary unit-delay steps. Anything that
 *      settles in that time (combinational logic of normal depth, counters,
 *      flip-flop circuits) behaves exactly as before, step for step.
 *   2. If the circuit is still changing after K steps, or sooner if the gate
 *      outputs have fallen into an exact 2-cycle (equal to two steps ago, which
 *      is what a symmetric latch does and unit-delay steps never escape),
 *      switch to "relax" passes: Gauss-Seidel, in place, in component-array
 *      order (the order parts were added). Each
 *      gate reads the newest value of its inputs, including outputs updated
 *      earlier in the same pass. That is the same as giving earlier gates a
 *      slightly shorter delay, so the gate added first wins a symmetric race.
 *      No Math.random: the same circuit always resolves the same way.
 *   3. As soon as a relax pass changes nothing, the gates are at a fixed point,
 *      and settle() goes back to step 1 (fresh K) so flip-flops can react to the
 *      resolved values with normal unit-delay timing.
 *
 * Why the fallback cannot create false clock edges:
 *   During relax passes every component in the 'Flip-Flops' category (dff, tff,
 *   jkff, srlatch: anything that keeps state in st) is FROZEN. Its eval() is not
 *   called, so st.prevClk and st.q do not move and its outputs are held. Only
 *   stateless parts (gates, inputs) are relaxed. So a flip-flop never samples a
 *   value produced mid-resolution, and in-place ordering can never let a bit
 *   race through two flip-flops on one edge (dff1.Q -> dff2.D in the same pass).
 *   A flip-flop only ever sees clock values in a real unit-delay step(), and it
 *   compares them with the last value it saw in a real step(), so a net that
 *   ends where it started produces no edge and a net that really moved 0 -> 1
 *   produces exactly one.
 *   Known limit: before the 2-cycle is detected, a symmetric latch output makes
 *   one real unit-delay wiggle (e.g. 0 -> 1 -> 0 at power-on). A flip-flop clocked
 *   straight from such a latch can see that one wiggle as an edge. (Before this
 *   change it saw a wiggle on every one of the maxSteps steps.)
 *
 * Genuine oscillators (a NOT fed back to itself, an odd ring of NOTs) have no
 *   fixed point under ANY update order, so relax passes keep toggling them and
 *   settle() stops at maxSteps. It never hangs. The last of the maxSteps updates
 *   is kept in reserve: if the circuit is still oscillating and its outputs
 *   happen to be exactly where they were when the call began, one more relax
 *   pass is used. So an oscillator always looks different after each call
 *   (frame) instead of aliasing to a frozen picture, and the bound stays
 *   maxSteps.
 *
 * Custom chips ('ic'): each copy simulates its inner circuit to rest inside
 *   its own eval(), so a chip acts like one part with one unit of delay. A chip
 *   that holds memory (a flip-flop, a feedback loop or such a chip inside) is
 *   frozen in relax passes exactly like a flip-flop; pure gate chips are not.
 *
 * settle() only reports "settled" when a real step() changed nothing, so
 *   "settle() then step() reports no change" remains a valid stability test.
 *   A long chain of plain gates (no feedback) that needs more than K steps
 *   still ends at the same values, because it has only one fixed point; the
 *   only difference is that its short glitches are hidden from flip-flops.
 */
(function (root) {
  'use strict';

  var JACOBI_STEPS = 16;

  function create(LogicDefs) {
    var DEFS = LogicDefs.DEFS;
    var pinsOf = LogicDefs.pinsOf;

    // Flip-flops, and chips that hold memory inside, are held still in relax passes.
    function isFrozenInRelax(c) {
      var d = DEFS[c.type];
      return !!(d && (d.category === 'Flip-Flops' || (d.isStateful && d.isStateful(c))));
    }

    function evalComp(c, ins) {
      var d = DEFS[c.type];
      var o = d ? d.eval(ins, c, sim.stateOf(c.id), sim.time) : [];
      return (o || []).map(function (v) { return v ? 1 : 0; });
    }

    // One Gauss-Seidel pass: evaluate stateless components in array order, in
    // place. Flip-flops are held. Returns true if any output changed.
    function relaxPass(circuit) {
      var comps = circuit.components || [], wires = circuit.wires || [];
      var live = new Set(), incoming = new Map(), i, j;
      for (i = 0; i < comps.length; i++) { live.add(comps[i].id); incoming.set(comps[i].id, []); }
      for (i = 0; i < wires.length; i++) {
        var w = wires[i];
        if (!live.has(w.from.c) || !incoming.has(w.to.c)) continue;
        incoming.get(w.to.c).push(w);
      }
      var changed = false;
      for (i = 0; i < comps.length; i++) {
        var c = comps[i];
        if (isFrozenInRelax(c)) continue;
        var n = pinsOf(c).inputs.length, z = new Array(n), list = incoming.get(c.id);
        for (j = 0; j < n; j++) z[j] = 0;
        for (j = 0; j < list.length; j++) {
          var p = list[j].to.p;
          if (p < 0 || p >= n) continue;
          if (sim.outValue(list[j].from.c, list[j].from.p)) z[p] = 1;
        }
        var nw = evalComp(c, z), old = sim.out.get(c.id) || [];
        for (j = 0; j < nw.length; j++) if ((old[j] || 0) !== nw[j]) { changed = true; break; }
        sim.out.set(c.id, nw);
        sim.ins.set(c.id, z);
      }
      return changed;
    }

    // Compare current outputs with a snapshot. gatesOnly skips flip-flops.
    function sameOutputs(snapshot, circuit, gatesOnly) {
      var comps = circuit.components || [];
      for (var i = 0; i < comps.length; i++) {
        if (gatesOnly && isFrozenInRelax(comps[i])) continue;
        var a = snapshot.get(comps[i].id) || [], b = sim.out.get(comps[i].id) || [];
        for (var j = 0; j < Math.max(a.length, b.length); j++) if ((a[j] || 0) !== (b[j] || 0)) return false;
      }
      return true;
    }

    var sim = {
      out: new Map(),
      ins: new Map(),
      st: new Map(),
      time: 0,

      stateOf: function (id) {
        var s = sim.st.get(id);
        if (!s) { s = {}; sim.st.set(id, s); }
        return s;
      },

      reset: function () {
        sim.out.clear(); sim.ins.clear(); sim.st.clear();
        sim.time = 0;
      },

      outValue: function (compId, pin) {
        var o = sim.out.get(compId);
        return (o && o[pin]) ? 1 : 0;
      },

      // One synchronous unit-delay step. Returns true if any output changed.
      step: function (circuit) {
        var comps = circuit.components || [], wires = circuit.wires || [];
        var live = new Set(), i, j;
        for (i = 0; i < comps.length; i++) live.add(comps[i].id);
        [sim.out, sim.ins, sim.st].forEach(function (m) {
          m.forEach(function (_, id) { if (!live.has(id)) m.delete(id); });
        });

        // gather inputs from the PREVIOUS step's committed outputs
        var inMap = new Map();
        for (i = 0; i < comps.length; i++) {
          var n = pinsOf(comps[i]).inputs.length;
          var z = new Array(n);
          for (j = 0; j < n; j++) z[j] = 0;
          inMap.set(comps[i].id, z);
        }
        for (i = 0; i < wires.length; i++) {
          var w = wires[i], arr = inMap.get(w.to.c);
          if (!arr || w.to.p < 0 || w.to.p >= arr.length) continue;
          if (!live.has(w.from.c)) continue;
          if (sim.outValue(w.from.c, w.from.p)) arr[w.to.p] = 1;
        }

        // evaluate everything, then commit at once
        var newOut = new Map(), changed = false;
        for (i = 0; i < comps.length; i++) newOut.set(comps[i].id, evalComp(comps[i], inMap.get(comps[i].id)));
        for (i = 0; i < comps.length; i++) {
          var id = comps[i].id, old = sim.out.get(id) || [], nw = newOut.get(id);
          for (j = 0; j < nw.length; j++) if ((old[j] || 0) !== nw[j]) { changed = true; break; }
          sim.out.set(id, nw);
          sim.ins.set(id, inMap.get(id));
        }
        return changed;
      },

      // Run until nothing changes or maxSteps updates (default 100) have been
      // used. Returns true if anything changed. See the design note at the top.
      settle: function (circuit, maxSteps) {
        var max = maxSteps == null ? 100 : maxSteps;
        var start = new Map(sim.out); // output arrays are replaced, never mutated, so a shallow copy is a snapshot
        var any = false, used = 0, run = 0, twoAgo = null;
        while (used < max) {
          if (run < JACOBI_STEPS) {
            var before = new Map(sim.out);
            used++; run++;
            if (!sim.step(circuit)) return any;
            any = true;
            // Gate outputs back where they were two steps ago = a symmetric
            // 2-cycle that unit-delay steps never escape: go to relax mode now
            // rather than after K. (Flip-flops are ignored here so that one
            // clocked by the wiggling latch cannot hide the cycle.)
            if (twoAgo && sameOutputs(twoAgo, circuit, true)) run = JACOBI_STEPS;
            twoAgo = before;
          } else {
            // keep the last update in reserve: see "Genuine oscillators" above
            if (used >= max - 1 && !sameOutputs(start, circuit)) break;
            used++;
            if (relaxPass(circuit)) any = true;
            else { run = 0; twoAgo = null; } // gates resolved with flip-flops held: back to unit-delay steps
          }
        }
        return any;
      }
    };
    return sim;
  }

  var LogicSim = { create: create, JACOBI_STEPS: JACOBI_STEPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = LogicSim;
  else root.LogicSim = LogicSim;
})(typeof window !== 'undefined' ? window : globalThis);
