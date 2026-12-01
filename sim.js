(function (root) {
  'use strict';

  function create(LogicDefs) {
    var DEFS = LogicDefs.DEFS;
    var pinsOf = LogicDefs.pinsOf;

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
        var inMap = new Map(), nIn = new Map();
        for (i = 0; i < comps.length; i++) {
          var n = pinsOf(comps[i]).inputs.length;
          nIn.set(comps[i].id, n);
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
        for (i = 0; i < comps.length; i++) {
          var c = comps[i], d = DEFS[c.type];
          var o = d ? d.eval(inMap.get(c.id), c, sim.stateOf(c.id), sim.time) : [];
          o = (o || []).map(function (v) { return v ? 1 : 0; });
          newOut.set(c.id, o);
        }
        for (i = 0; i < comps.length; i++) {
          var id = comps[i].id, old = sim.out.get(id) || [], nw = newOut.get(id);
          for (j = 0; j < nw.length; j++) if ((old[j] || 0) !== nw[j]) { changed = true; break; }
          sim.out.set(id, nw);
          sim.ins.set(id, inMap.get(id));
        }
        return changed;
      },

      settle: function (circuit, maxSteps) {
        var max = maxSteps == null ? 100 : maxSteps, any = false;
        for (var k = 0; k < max; k++) {
          if (!sim.step(circuit)) break;
          any = true;
        }
        return any;
      }
    };
    return sim;
  }

  var LogicSim = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = LogicSim;
  else root.LogicSim = LogicSim;
})(typeof window !== 'undefined' ? window : globalThis);
