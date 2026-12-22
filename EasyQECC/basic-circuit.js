// Ideal serial Pauli measurements from the placed checks, in PCM column order.
export function extractionCircuit(layout) {
  if (!layout?.data_of_qubit || !layout?.ancilla_of_stab) return null;
  if (layout.bridge_profile) return scheduledCircuit(layout, layout.bridge_profile.primary);
  const data = layout.data_of_qubit;
  const checks = [];
  const gates = [];
  let flagCount = 0;

  for (const [i, ancilla] of layout.ancilla_of_stab.entries()) {
    const x = layout.h_x?.[i];
    const z = layout.h_z?.[i];
    if (!x || !z || !Number.isInteger(ancilla)) return null;
    const support = [];
    for (const [q, vertex] of data.entries()) {
      const pauli = x[vertex] ? (z[vertex] ? "Y" : "X") : z[vertex] ? "Z" : null;
      if (pauli) support.push({ q, vertex, pauli });
    }
    if (!support.length) return null;
    const isZ = support.every(term => term.pauli === "Z");
    const basis = isZ ? "Z" : "X";
    const flagBasis = isZ ? "X" : "Z";
    const route = layout.bridge_of_stab?.[i];
    const flags = (route?.members.slice(1) ?? []).map(vertex => ({ vertex, index: flagCount++, bridge: true }));
    for (const vertex of layout.flags_of_stab?.[i] ?? []) flags.push({ vertex, index: flagCount++ });
    const check = { ancilla, support, flags, firstGate: gates.length };
    const add = (kind, op, qubits, bit) => gates.push({ kind, op, qubits, bit, check: i });
    if (route) {
      // Prepare a cat state on a rooted tree. Each data qubit is touched
      // exactly once. Undo the tree, then read X on the root and Z elsewhere.
      const tree = [...flags.filter(f => !f.bridge).map(f => [ancilla, f.vertex]), ...route.edges];
      add("prepare", "X", [ancilla]);
      for (const f of flags) add("prepare", "Z", [f.vertex]);
      for (const e of tree) add("control", "X", e);
      support.forEach(({ vertex, pauli }, j) => add("control", pauli, [route.controls[j], vertex]));
      for (const e of tree.reverse()) add("control", "X", e);
      add("measure", "X", [ancilla], i);
      for (const f of flags) add("measure", "Z", [f.vertex], layout.ancilla_of_stab.length + f.index);
      check.endGate = gates.length;
      checks.push(check);
      continue;
    }
    const couple = ({ vertex, pauli }) => {
      add("control", isZ ? "X" : pauli, isZ ? [vertex, ancilla] : [ancilla, vertex]);
    };
    const flagGate = ({ vertex }) => add("control", "X", isZ ? [vertex, ancilla] : [ancilla, vertex]);

    add("prepare", basis, [ancilla]);
    for (const { vertex } of flags) add("prepare", flagBasis, [vertex]);
    if (flags.length) {
      // Bracket the interior interactions with the paired flag gates.
      const end = support.length > 2 ? 1 : 0;
      support.slice(0, end).forEach(couple);
      flags.forEach(flagGate);
      support.slice(end, support.length - end).forEach(couple);
      for (let j = flags.length - 1; j >= 0; j--) flagGate(flags[j]);
      support.slice(support.length - end).forEach(couple);
    } else {
      support.forEach(couple);
    }
    add("measure", basis, [ancilla], i);
    for (const { vertex, index } of flags) add("measure", flagBasis, [vertex], layout.ancilla_of_stab.length + index);
    check.endGate = gates.length;
    checks.push(check);
  }
  return checks.length ? { data, checks, gates, flagCount } : null;
}

// The flagCount field and flag_det index space include both kinds of
// measurement. Only the separate F sites count towards the requested φ.
export function readoutsPerRound(circuit) {
  const bridgeSites = new Set(), flagSites = new Set();
  const bridge_bits = [], flag_bits = [], flags_per_check = [];
  for (const check of circuit.checks) {
    let count = 0;
    for (const f of check.flags) {
      if (f.bridge) {
        bridgeSites.add(f.vertex);
        bridge_bits.push(f.index);
      } else {
        flagSites.add(f.vertex);
        flag_bits.push(f.index);
        count++;
      }
    }
    flags_per_check.push(count);
  }
  bridge_bits.sort((a,b) => a-b);
  flag_bits.sort((a,b) => a-b);
  return { bridge_sites: bridgeSites.size, flag_sites: flagSites.size,
    bridge_bits, flag_bits, flags_per_check };
}

// Preserve acquisition order across the overlapping reset/readout layers.
// A check can span several nonconsecutive gate indices.
export function scheduledCircuit(layout, ops) {
  const { wires } = layout.bridge_profile;
  const data = layout.data_of_qubit;
  const labels = [...new Set(ops.map(g => g[1]))];
  let flagCount = 0;
  const checks = labels.map(label => {
    const group = ops.filter(g => g[1] === label);
    const ancilla = wires[group.find(g => g[5] === "s")[3]];
    const flags = group.filter(g => g[5] === "f" || g[5] === "g").map(g =>
      ({ vertex: wires[g[3]], index: flagCount++, bridge: true }));
    const support = group.filter(g => g[4] >= 0 && g[4] < data.length).map(g =>
      ({ q: g[4], vertex: wires[g[4]], pauli: g[2][1] })).sort((a, b) => a.q - b.q);
    return { label, ancilla, flags, support };
  });
  const gates = ops.map(([tick, label, op, a, b, role], j) => {
    const i = labels.indexOf(label);
    const check = checks[i];
    check.firstGate ??= j;
    check.endGate = j + 1;
    const gate = { tick, check: i, qubits: b < 0 ? [wires[a]] : [wires[a], wires[b]] };
    if (op === "reset") return { ...gate, kind: "prepare", op: "Z" };
    if (op === "H") return { ...gate, kind: "h", op };
    if (op === "Mz") {
      const bit = role === "s" ? i : checks.length + check.flags.find(f => f.vertex === wires[a]).index;
      return { ...gate, kind: "measure", op: "Z", bit, role };
    }
    return { ...gate, kind: "control", op: op[1] };
  });
  return { data, checks, gates, flagCount };
}
