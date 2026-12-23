// Check the physical result against the request, including the same two
// logical Pauli bits at every row and column after a physical remapping.
const same = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  a.length === b.length && a.every((value, i) => value === b[i]);
const sameSites = (a, b) => same(a.data_of_qubit, b.data_of_qubit) &&
  same(a.ancilla_of_stab, b.ancilla_of_stab);

export function validPlacement(seed, a, options, ids) {
  const { layout, placement, candidates, limits } = a;
  if (options.placement !== "auto" && options.placement_limit == null) {
    return !placement && candidates.length <= limits.limit && sameSites(seed, layout) &&
      ["h_x", "h_z"].every(h => JSON.stringify(seed[h]) === JSON.stringify(layout[h]));
  }
  if (placement?.mode !== "auto" || placement.limit !== (options.placement_limit ?? 2) ||
      ["n", "m", "rank", "k", "distinct_ancilla"].some(k => (layout[k] ?? null) !== (seed[k] ?? null))) return false;
  const { positions, selected } = placement;
  const valid = v => Number.isSafeInteger(v) && v >= 0 && v < ids.length;
  if (!positions.length || positions.length > placement.limit + 1 ||
      !sameSites(positions[0], seed) || !Number.isInteger(selected) ||
      positions[selected]?.best !== a.chosen || !sameSites(positions[selected], layout) ||
      candidates[a.chosen].position !== selected ||
      candidates.some(c => !Number.isInteger(c.position) || !positions[c.position] ||
        c.qubits > limits.max_qubits || c.flag_sites > limits.max_flag_sites ||
        c.bridge_sites > limits.max_bridge_sites)) return false;
  for (const [i, p] of positions.entries()) {
    const data = new Set(p.data_of_qubit);
    const roots = p.ancilla_of_stab;
    if (data.size !== seed.n || p.data_of_qubit.length !== seed.n || roots.length !== seed.m ||
        !p.data_of_qubit.every(valid) || roots.some(v => !valid(v) || data.has(v)) ||
        (seed.distinct_ancilla && new Set(roots).size !== seed.m) ||
        p.moved_data !== seed.data_of_qubit.filter((v,j) => v !== p.data_of_qubit[j]).length ||
        p.moved_ancillas !== seed.ancilla_of_stab.filter((v,j) => v !== roots[j]).length ||
        candidates.filter(c => c.position === i).length !== p.rated || p.rated > limits.limit ||
        (p.rated ? candidates[p.best]?.position !== i : p.best !== null)) return false;
  }
  const data = new Set(layout.data_of_qubit);
  if (layout.data.length !== ids.length || layout.data.some((d,v) => d !== Number(data.has(v)))) return false;
  for (const h of ["h_x","h_z"]) {
    if (layout[h].length !== seed.m || layout[h].some((row,i) =>
      row.length !== ids.length || row.some((x,v) => x !== 0 && !data.has(v)) ||
      layout.data_of_qubit.some((v,q) => row[v] !== seed[h][i][seed.data_of_qubit[q]]))) return false;
  }
  for (const [field, moves] of [["data_of_qubit", placement.data_moves], ["ancilla_of_stab", placement.ancilla_moves]]) {
    let count = 0;
    for (const [i, v] of seed[field].entries()) {
      const u = layout[field][i];
      if (v === u) continue;
      const move = moves[count++];
      if (move?.index !== i || move.from !== ids[v] || move.to !== ids[u]) return false;
    }
    if (moves.length !== count) return false;
  }
  return true;
}
