// Ideal serial Pauli measurements from the placed checks, in PCM column order.
export function extractionCircuit(layout) {
  if (!layout?.data_of_qubit || !layout?.ancilla_of_stab) return null;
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
    const flags = (layout.flags_of_stab?.[i] ?? []).map(vertex => ({ vertex, index: flagCount++ }));
    const check = { ancilla, support, flags, firstGate: gates.length };
    const add = (kind, op, qubits, bit) => gates.push({ kind, op, qubits, bit, check: i });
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

function parity(bits) {
  let result = 0n;
  while (bits) {
    result ^= 1n;
    bits &= bits - 1n;
  }
  return result;
}

function orderedBits(bits, width) {
  return Array.from({ length: width }, (_, i) => bits & (1n << BigInt(i)) ? "1" : "0").join("");
}

export function decoderRows(circuit, mode) {
  const { data, checks, gates, flagCount } = circuit;
  const n = data.length;
  const m = checks.length;
  const shift = BigInt(n);
  const wordMask = (1n << shift) - 1n;
  const errorMask = (1n << (2n * shift)) - 1n;
  const xBits = data.map((_, i) => 1n << BigInt(i));
  const zBits = xBits.map(bit => bit << shift);
  const rows = checks.map(({ support }) => support.reduce((word, { q, pauli }) =>
    word | (pauli === "Z" ? 0n : xBits[q]) | (pauli === "X" ? 0n : zBits[q]), 0n));
  const syndrome = error => rows.reduce((result, row, i) =>
    result | (parity(((error & wordMask) & (row >> shift)) ^ ((error >> shift) & (row & wordMask))) << BigInt(i)), 0n);

  const basis = new Map();
  for (let row of rows) {
    while (row) {
      const pivot = row & -row;
      if (!basis.has(pivot)) {
        basis.set(pivot, row);
        break;
      }
      row ^= basis.get(pivot);
    }
  }
  const pivots = [...basis].sort(([a], [b]) => a < b ? -1 : 1);
  const classify = new Map();
  const groups = new Map();

  function record(signature) {
    const error = signature & errorMask;
    let classification = classify.get(error);
    if (!classification) {
      let representative = error;
      for (const [pivot, row] of pivots) {
        if (representative & pivot) representative ^= row;
      }
      classification = { syndrome: orderedBits(syndrome(error), m), representative };
      classify.set(error, classification);
    }
    let syndromeBits = classification.syndrome;
    let flags = "";
    let finalSyndrome = "";
    if (mode === "circuit") {
      const readouts = signature >> (2n * shift);
      syndromeBits = orderedBits(readouts, m);
      flags = orderedBits(readouts >> BigInt(m), flagCount);
      finalSyndrome = classification.syndrome;
    }
    const key = [syndromeBits, flags, finalSyndrome].join("/");
    if (!groups.has(key)) groups.set(key, { syndrome: syndromeBits, flags, finalSyndrome, classes: new Map() });
    const classes = groups.get(key).classes;
    if (!classes.has(classification.representative)) classes.set(classification.representative, error);
  }

  record(0n);
  if (mode === "circuit") {
    // Propagate a Pauli at every fault location to the recorded bits and final
    // data. The backward pass tracks the effect of inserting X or Z on each wire.
    const x = new Map(data.map((v, i) => [v, xBits[i]]));
    const z = new Map(data.map((v, i) => [v, zBits[i]]));
    for (let i = gates.length - 1; i >= 0; i--) {
      const { kind, op, qubits: [a, b], bit } = gates[i];
      if (kind === "measure") {
        const flip = 1n << (2n * shift + BigInt(bit));
        record(flip);
        x.set(a, op === "Z" ? flip : 0n);
        z.set(a, op === "X" ? flip : 0n);
        continue;
      }
      const ax = x.get(a) ?? 0n;
      const az = z.get(a) ?? 0n;
      if (kind === "prepare") {
        record(ax);
        record(az);
        record(ax ^ az);
        x.set(a, 0n);
        z.set(a, 0n);
        continue;
      }
      const bx = x.get(b) ?? 0n;
      const bz = z.get(b) ?? 0n;
      for (const left of [0n, ax, az, ax ^ az]) {
        for (const right of [0n, bx, bz, bx ^ bz]) record(left ^ right);
      }
      x.set(a, ax ^ (op === "X" ? bx : op === "Y" ? bx ^ bz : bz));
      if (op !== "X") x.set(b, bx ^ az);
      if (op !== "Z") z.set(b, bz ^ az);
    }
    for (const v of data) {
      const ax = x.get(v) ?? 0n;
      const az = z.get(v) ?? 0n;
      record(ax);
      record(az);
      record(ax ^ az);
    }
  } else {
    for (let i = 0; i < n; i++) {
      record(xBits[i]);
      record(zBits[i]);
      record(xBits[i] ^ zBits[i]);
    }
  }

  function pauliString(error) {
    const terms = [];
    for (let q = 0; q < n; q++) {
      const hasX = (error & xBits[q]) !== 0n;
      const hasZ = (error & zBits[q]) !== 0n;
      if (hasX || hasZ) terms.push(`${hasX ? hasZ ? "Y" : "X" : "Z"}q${q + 1}`);
    }
    return terms.join(" ") || "I";
  }

  return [...groups.keys()].sort().map(key => {
    const { syndrome, flags, finalSyndrome, classes } = groups.get(key);
    return { syndrome, flags, finalSyndrome, corrections: [...classes.values()].map(pauliString) };
  });
}
