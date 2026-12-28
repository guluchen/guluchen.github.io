import { edgeKey } from "./hardware.js?v=20261223-placement1";
export { hardware } from "./hardware.js?v=20261223-placement1";

// A bridge is a connected set of one, two or three ancillas. The data
// assignment is shared by all checks. Optional flag wires are additional.
const range = n => Array.from({ length: n }, (_, i) => i);
const timedOut = Symbol("time limit");
const maxRows = req => req.distinct_ancilla ? 1 :
  req.max_shared_ancilla == null ? Infinity : 1 + req.max_shared_ancilla;

export function readMatrix(text, code) {
  const rows = text.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith("#"));
  const n = rows[0]?.length;
  if (!n || rows.some(s => s.length !== n || !/^[IXYZ]+$/.test(s) || !/[XYZ]/.test(s))) {
    throw new Error("Expected nonempty, equal-length Pauli rows.");
  }
  const support = rows.map(s => range(n).filter(q => s[q] !== "I"));
  const css = rows.every(s => !/[YZ]/.test(s) || !/[XY]/.test(s));
  const basis = new Map();
  const masks = [];
  for (let i = 0; i < rows.length; i++) {
    let x = 0n, z = 0n;
    for (const q of support[i]) {
      if (rows[i][q] !== "Z") x |= 1n << BigInt(q);
      if (rows[i][q] !== "X") z |= 1n << BigInt(q);
    }
    for (const [a, b] of masks) {
      let bits = (a & z) ^ (b & x), odd = false;
      while (bits) { bits &= bits - 1n; odd = !odd; }
      if (odd) throw new Error("The PCM has noncommuting checks.");
    }
    masks.push([x, z]);
    let row = (x << BigInt(n)) | z;
    while (row) {
      const pivot = row & -row;
      if (!basis.has(pivot)) { basis.set(pivot, row); break; }
      row ^= basis.get(pivot);
    }
  }
  const m = rows.length, k = n - basis.size;
  const weight = Math.max(...support.map(s => s.length));
  if (code && (code.n !== n || code.k !== k || code.m !== m || code.weight !== weight ||
      (code.type != null && (code.type === "CSS") !== css))) {
    throw new Error("PCM and placement index disagree for " + code.id + ".");
  }
  return { n, k, m, weight, css, rows, support, ...(code?.d ? { catalog_distance: code.d } : {}) };
}

// Every connected three-vertex subgraph has a center and two neighbors.
// Use the union of hard and optional edges here. This is an upper bound,
// never a certificate of feasibility under AMO groups.
export function bridgeBounds(hw, request, deadline = Infinity) {
  const limit = request.bridge_qubits + 1;
  const phi = request.flags_per_ancilla || 0;
  const { adj, vertices } = hw;
  const capacity = Array(limit + 1).fill(0);
  const witness = Array(limit + 1);
  const reach = vertices.map(() => 0);
  const centerCapacity = vertices.map(() => 0);
  // Retain local domains for small/sparse hardware. Dense graphs can have
  // cubic numbers of triples, so discard the optional cache when it grows.
  let blocks = [], entries = 0;
  let scanned = 0;
  function consider(members) {
    if ((++scanned & 1023) === 0 && performance.now() >= deadline) throw timedOut;
    const outer = new Set();
    let rootOK = false;
    for (const u of members) {
      let free = 0;
      for (const v of adj[u]) if (!members.includes(v)) { free++; outer.add(v); }
      if (free >= phi) rootOK = true;
    }
    const size = members.length;
    if (!rootOK || outer.size <= phi) return;
    const available = outer.size - phi;
    const center = members[0];
    centerCapacity[center] = Math.max(centerCapacity[center], available);
    if (size === 2) centerCapacity[members[1]] = Math.max(centerCapacity[members[1]], available);
    if (blocks && (size < 3 || (center < members[1] && center < members[2]) ||
        !adj[members[1]].includes(members[2]))) {
      if ((entries += outer.size + size) > 180000) blocks = null;
      else blocks.push({ members, outer: [...outer], available });
    }
    if (capacity[size] < available) {
      capacity[size] = available;
      witness[size] = { members, outer: [...outer] };
    }
    for (const v of outer) reach[v] = Math.max(reach[v], available);
  }
  for (const v of vertices) {
    consider([v]);
    for (let a = 0; a < adj[v].length; a++) {
      const u = adj[v][a];
      if (u > v) consider([v, u]);
      if (limit === 3) for (let b = a + 1; b < adj[v].length; b++) {
        consider([v, u, adj[v][b]]);
      }
    }
  }
  const minGroup = w => capacity.findIndex((cap, size) => size > 0 && cap >= w);
  const degrees = adj.map(row => row.length).sort((a, b) => b - a);
  const sockets = [0], external = [0];
  for (const d of degrees) {
    sockets.push(sockets.at(-1) + d);
    external.push(external.at(-1) + Math.max(0, d - 2));
  }
  blocks?.sort((a, b) => a.members.length - b.members.length || b.available - a.available);
  return { capacity, reach, witness, minGroup, max: Math.max(...capacity),
    blocks, centerCapacity, sockets, external, pairs: new Map() };
}

// A pair of overlapping checks needs common *external* sites after removing
// both groups. Ignore AMO competition and root identity for this necessary
// condition. A large search falls through to SAT instead of excluding a code.
function pairFits(bounds, request, a, b, overlap, budget) {
  if (!bounds.blocks) return true;
  const phi = request.flags_per_ancilla || 0;
  const distinct = maxRows(request) === 1;
  const cap = Math.min(budget, 2 * (request.bridge_qubits + 1));
  const key = [a, b, overlap, cap, distinct, phi].join(",");
  if (bounds.pairs.has(key)) return bounds.pairs.get(key);
  const finish = result => { bounds.pairs.set(key, result); return result; };
  let work = 0;
  for (const left of bounds.blocks) {
    if (left.available < a) continue;
    if (left.members.length + (distinct ? bounds.minGroup(b) : 0) > cap) break;
    const A = new Set(left.outer);
    for (const right of bounds.blocks) {
      if (++work > 30000) return finish(true);
      if (distinct && left.members.length + right.members.length > cap) break;
      if (right.available < b || right.members.length > cap) continue;
      const shared = right.members.filter(v => left.members.includes(v)).length;
      if ((distinct && shared) || left.members.length + right.members.length - shared > cap) continue;
      const x = A.size - right.members.filter(v => A.has(v)).length;
      if (x < a + phi) continue;
      let y = 0, both = 0;
      for (const v of right.outer) {
        if (left.members.includes(v)) continue;
        y++;
        if (A.has(v)) both++;
      }
      if (y >= b + phi && both >= overlap && x + y - both >= a + b - overlap + (distinct ? 2 : 1) * phi) {
        return finish(true);
      }
    }
  }
  return finish(false);
}

export function fitsBridgeBudget(code, hw, bounds, request) {
  if (code.weight > bounds.max) return false;
  const phi = request.flags_per_ancilla || 0;
  const capacity = maxRows(request);
  // Each participating check must touch a data column via at least one
  // neighbour. Each such helper can serve at most capacity checks.
  if (code.maxColumn > bounds.sockets[1] * capacity) return false;
  const free = hw.N - code.n - Math.max(phi, Math.ceil(phi * code.m / capacity));
  if (free * capacity < code.m) return false;
  if (free < bounds.minGroup(code.weight)) return false;
  let minimum = 0;
  if (capacity === 1) {
    const counts = code.checksAtLeast;
    for (let w = 1; w <= code.weight; w++) {
      minimum += (counts[w - 1] - (counts[w] || 0)) * bounds.minGroup(w);
    }
    if (minimum > free) return false;
    // Each check needs one link per term and phi flags. A forest of m
    // disjoint groups with t members spends 2(t-m) degree slots internally.
    const required = counts.reduce((x, y) => x + y, 0) + phi * code.m;
    if (required > bounds.external[free] + 2 * code.m) return false;
  } else {
    // A zero column would imply distance one. For manual matrices count
    // the participating columns directly. Every one needs a physical edge.
    const active = code.support ? new Set(code.support.flat()).size : code.d >= 2 ? code.n : 0;
    if (active + phi > bounds.sockets[free]) return false;
  }
  return (code.checkOverlaps ?? []).every(([a, b, both]) =>
    pairFits(bounds, request, a, b, both, capacity === 1 ?
      free - minimum + bounds.minGroup(a) + bounds.minGroup(b) : free));
}

function makeLayout(hw, pcm, data, routes, flags, extra = {}) {
  const { n, m, k, css, rows } = pcm;
  const occupied = new Set(data);
  const physical = rows.map(row => {
    const placed = Array(hw.N).fill("I");
    data.forEach((v, q) => { placed[v] = row[q]; });
    return placed;
  });
  return {
    ...(pcm.catalog_distance ? { catalog_distance: pcm.catalog_distance } : {}),
    n, m, k, rank: n - k, css, data: hw.vertices.map(v => Number(occupied.has(v))),
    data_of_qubit: data, ancilla_of_stab: routes.map(r => r.members[0]),
    flags_of_stab: flags, bridge_of_stab: routes,
    h_x: physical.map(row => row.map(p => Number(p === "X" || p === "Y"))),
    h_z: physical.map(row => row.map(p => Number(p === "Z" || p === "Y"))),
    ...extra,
  };
}

// Root the tree at the measurement ancilla. In order, every tree edge
// attaches a fresh member. Decode by visiting the edges in reverse.
function route(members, root, targets, connected, keepRoot = false) {
  // Discard unnecessary branches, preserving the readout site when it
  // couples to every flag in this check. The solver is allowed to select spare members.
  const roots = keepRoot ? [root] : [root, ...members.filter(v => v !== root)];
  for (const u of roots) {
    if (targets.every(v => connected(u, v))) return { members: [u], edges: [], controls: targets.map(() => u) };
  }
  if (members.length === 3) {
    outer: for (const u of roots) for (const v of members) {
      if (u !== v && connected(u, v) && targets.every(x => connected(u, x) || connected(v, x))) {
        root = u;
        members = [u, v];
        break outer;
      }
    }
  }
  const seen = [root], edges = [];
  for (const a of seen) {
    for (const b of members) if (!seen.includes(b) && connected(a, b)) {
      seen.push(b);
      edges.push([a, b]);
    }
  }
  const load = new Map(seen.map(v => [v, 0]));
  const controls = targets.map(v => {
    const choices = seen.filter(a => connected(a, v));
    const u = choices.sort((a, b) => load.get(a) - load.get(b))[0];
    load.set(u, load.get(u) + 1);
    return u;
  });
  return { members: seen, edges, controls };
}

// Independently verify an extracted witness, including all couplers used by
// different checks over the entire run. No flag may also serve as data or a bridge member.
export function checkLayout(hw, pcm, request, layout) {
  const data = layout.data_of_qubit, assigned = new Set(data);
  const used = new Set(), flags = new Set(), required = new Set();
  const loads = new Uint16Array(hw.N), capacity = maxRows(request);
  const valid = v => Number.isInteger(v) && v >= 0 && v < hw.N;
  function check(ok) { if (!ok) throw new Error("Invalid bridge placement witness."); }
  function link(u, v) {
    check(valid(u) && valid(v) && hw.adj[u].includes(v));
    required.add(edgeKey(u, v));
  }
  check(assigned.size === pcm.n && data.length === pcm.n && data.every(valid));
  check(!request.css || pcm.css);
  check(layout.bridge_of_stab.length === pcm.m);
  for (const [i, support] of pcm.support.entries()) {
    const { members, edges, controls } = layout.bridge_of_stab[i];
    const root = layout.ancilla_of_stab[i], tree = new Set([root]);
    check(members[0] === root && members.length <= request.bridge_qubits + 1);
    for (const v of members) {
      check(valid(v) && !assigned.has(v) && !flags.has(v));
      check(++loads[v] <= capacity);
      used.add(v);
    }
    for (const [u, v] of edges) {
      check(tree.has(u) && !tree.has(v));
      link(u, v);
      tree.add(v);
    }
    check(tree.size === members.length && new Set(members).size === tree.size && members.every(v => tree.has(v)));
    check(controls.length === support.length);
    support.forEach((q, j) => {
      check(tree.has(controls[j]));
      link(controls[j], data[q]);
    });
    check(layout.flags_of_stab[i].length === (request.flags_per_ancilla || 0));
    const row = new Set();
    for (const v of layout.flags_of_stab[i]) {
      check(!assigned.has(v) && !used.has(v) && !row.has(v));
      check(++loads[v] <= capacity);
      row.add(v);
      flags.add(v);
      link(root, v);
    }
    data.forEach((v, q) => {
      const p = pcm.rows[i][q];
      check(Boolean(layout.h_x[i][v]) === (p === "X" || p === "Y"));
      check(Boolean(layout.h_z[i][v]) === (p === "Z" || p === "Y"));
    });
  }
  if (layout.bridge_profile) {
    const { wires, required, limit } = layout.bridge_profile;
    check(!request.distinct_ancilla && !request.flags_per_ancilla && limit === request.bridge_qubits);
    check(wires.length === pcm.n + 3 && wires.every(valid) && new Set(wires).size === wires.length);
    check(data.every((v, q) => v === wires[q]));
    for (const [u, v] of required) link(u, v);
  }
  for (const group of hw.groups) check(group.filter(key => required.has(key)).length <= 1);
  layout.distinct_ancilla = capacity === 1;
  layout.active_couplers = [...required].filter(key => !hw.hard.has(key)).map(key => key.split(":").map(Number));
  return layout;
}

export function layoutForRoutes(hw, pcm, request, data, routes, flags, extra) {
  return checkLayout(hw, pcm, request, makeLayout(hw, pcm, data, routes, flags, extra));
}

// A compact shared witness needs no SAT if every column fits around one
// connected block. Use only permanent couplers for this shortcut.
export function compactLayout(hw, pcm, request, bounds) {
  if (maxRows(request) < pcm.m || request.distinct_ancilla || request.flags_per_ancilla || hw.groups.length) return null;
  const size = bounds.minGroup(pcm.n);
  if (size < 0) return null;
  const { members, outer } = bounds.witness[size];
  const data = outer.slice(0, pcm.n);
  const routes = pcm.support.map(s => route(members, members[0], s.map(q => data[q]),
    (u, v) => hw.hard.has(edgeKey(u, v))));
  return layoutForRoutes(hw, pcm, request, data, routes, routes.map(() => []));
}

// Small-instance search over the complete set of connected groups. Return
// null on a budget limit or unsupported hardware, never UNSAT for a timeout.
// Data locations must lie in the common external domains of all their checks.
// Once the data are fixed, solve the much smaller group and flag assignment.
export function searchGroups(hw, pcm, request, bounds, deadline) {
  const phi = request.flags_per_ancilla || 0;
  const capacity = maxRows(request);
  if (!bounds.blocks || hw.groups.length || pcm.n > 12 || pcm.m > 14 || phi > 2 ||
      (request.css && !pcm.css) || performance.now() >= deadline) return null;
  const { vertices, adj } = hw;
  const bySite = vertices.map(() => []);
  for (const block of bounds.blocks) for (const v of block.outer) bySite[v].push(block);
  const data = range(pcm.n).map(() => -1);
  const occupied = new Uint8Array(hw.N);
  const incidence = data.map(() => []);
  pcm.support.forEach((support, i) => support.forEach(q => incidence[q].push(i)));
  const assignment = [], flags = [];
  const reserved = new Uint8Array(hw.N), loads = new Uint16Array(hw.N);
  const linked = (u, v) => adj[u].includes(v);
  function checkTime() {
    if (performance.now() >= deadline) throw timedOut;
  }

  function allocate(order, domains, index) {
    checkTime();
    if (index === order.length) return true;
    const i = order[index];
    for (const { members } of domains[i]) {
      if (members.some(u => reserved[u] || loads[u] >= capacity)) continue;
      for (const u of members) loads[u]++;
      for (const root of phi ? members : [members[0]]) {
        const sites = phi ? adj[root].filter(v => !(occupied[v] || loads[v] || reserved[v] >= capacity)) : [];
        const selected = [];
        function reserve(start) {
          if (selected.length === phi) {
            if (!allocate(order, domains, index + 1)) return false;
            assignment[i] = route(members, root, pcm.support[i].map(q => data[q]), linked, phi > 0);
            flags[i] = selected.slice();
            return true;
          }
          for (let j = start; j <= sites.length - (phi - selected.length); j++) {
            const v = sites[j];
            selected.push(v);
            reserved[v]++;
            if (reserve(j + 1)) return true;
            reserved[v]--;
            selected.pop();
          }
          return false;
        }
        if (reserve(0)) return true;
        checkTime();
      }
      for (const u of members) loads[u]--;
    }
    return false;
  }

  const order = [];
  const hits = pcm.support.map(() => 0);
  const pending = new Set(range(pcm.n));
  while (pending.size) {
    const score = q => incidence[q].reduce((s, i) => s + 2 ** hits[i], 0);
    const q = [...pending].sort((a, b) => score(b) - score(a))[0];
    order.push(q);
    pending.delete(q);
    for (const i of incidence[q]) hits[i]++;
  }
  hits.fill(0);
  // Exchanging two equal-incidence columns changes no required coupling.
  const before = order.map((q, depth) => order.slice(0, depth).reverse()
    .find(p => incidence[p].join() === incidence[q].join()));

  function assign(depth, domains) {
    checkTime();
    if (depth === pcm.n) {
      const sorted = range(pcm.m).sort((i, j) => domains[i].length - domains[j].length);
      return allocate(sorted, domains, 0);
    }
    const q = order[depth];
    // Prefer sites that keep the most possible connected groups alive.
    const scores = new Float64Array(hw.N);
    const count = new Uint32Array(hw.N);
    for (const i of incidence[q]) {
      if (domains[i] == null) continue;
      count.fill(0);
      for (const { outer } of domains[i]) for (const v of outer) count[v]++;
      for (const v of vertices) scores[v] += count[v] ? Math.log(count[v]) : -Infinity;
    }
    const sites = vertices.filter(v => !occupied[v] && Number.isFinite(scores[v]) &&
      (before[depth] == null || v > data[before[depth]]) &&
      Math.ceil(incidence[q].length / capacity) <= adj[v].length);
    sites.sort((a, b) => scores[b] - scores[a] || bySite[b].length - bySite[a].length);
    for (const i of incidence[q]) hits[i]++;
    for (const v of sites) {
      checkTime();
      data[q] = v;
      occupied[v] = 1;
      const next = domains.slice();
      let valid = true;
      for (let i = 0; i < pcm.m; i++) {
        if (!hits[i]) continue;
        const touches = incidence[q].includes(i);
        const need = pcm.support[i].length - hits[i] + phi;
        const active = domains[i] || bySite[v];
        next[i] = active.filter(({ members, outer, available }) => {
          if (available < pcm.support[i].length || (touches && domains[i] && !outer.includes(v)) ||
              members.some(u => occupied[u])) return false;
          let free = 0;
          for (const u of outer) free += 1 - occupied[u];
          return free >= need;
        });
        if (!next[i].length) { valid = false; break; }
      }
      if (valid && assign(depth + 1, next)) return true;
      occupied[v] = 0;
      data[q] = -1;
    }
    for (const i of incidence[q]) hits[i]--;
    return false;
  }
  try {
    if (!assign(0, Array(pcm.m).fill(null))) return { status: "none" };
    return { status: "found", layout: layoutForRoutes(hw, pcm, request, data, assignment, flags) };
  } catch (error) {
    if (error === timedOut) return null;
    throw error;
  }
}

// Linear sequential counters. Avoid a variable for every triple of sites.
// Each check selects a star center H and at most bridge_qubits other members.
// With three members the readout root may differ from that center.
function encode(sat, hw, pcm, request, bounds, deadline) {
  const { vertices, adj, groups } = hw;
  const phi = request.flags_per_ancilla || 0;
  let next = 0, clauses = 0;
  const fresh = () => ++next;
  const vector = () => vertices.map(fresh);
  function add(lits) {
    if ((clauses++ & 1023) === 0 && performance.now() >= deadline) throw timedOut;
    sat.addClause(lits);
  }
  function atMost(lits, k) {
    if (lits.length <= k) return;
    let prev = [];
    for (let i = 0; i < lits.length; i++) {
      const x = lits[i];
      if (prev.length === k) add([-x, -prev[k - 1]]);
      if (i === lits.length - 1) break;
      const now = Array.from({ length: Math.min(i + 1, k) }, fresh);
      add([-x, now[0]]);
      for (let j = 0; j < prev.length; j++) {
        add([-prev[j], now[j]]);
        if (j + 1 < k) add([-prev[j], -x, now[j + 1]]);
      }
      prev = now;
    }
  }
  function exactlyOne(lits) { add(lits); atMost(lits, 1); }
  const potential = new Map();
  for (const group of groups) {
    for (const key of group) if (!potential.has(key)) potential.set(key, fresh());
    atMost(group.map(key => potential.get(key)), 1);
  }
  // A potential link counts only if it is enabled globally AND has its
  // required member. Hard couplers impose no activation condition.
  function nearby(row, v) {
    return adj[v].map(u => {
      const edge = potential.get(edgeKey(u, v));
      if (!edge) return row[u];
      const lit = fresh();
      add([-lit, row[u]]);
      add([-lit, edge]);
      return lit;
    });
  }
  const data = range(pcm.n).map(vector);
  const members = range(pcm.m).map(vector);
  const flagSlots = range(pcm.m).map(() => range(phi).map(vector));
  const slots = flagSlots.flat();
  const capacity = maxRows(request);
  const incidence = range(pcm.n).map(() => []);
  pcm.support.forEach((s, i) => s.forEach(q => incidence[q].push(i)));
  const columns = new Map();
  for (const [q, row] of data.entries()) {
    exactlyOne(row);
    const degree = Math.max(Math.min(1, incidence[q].length), Math.ceil(incidence[q].length / capacity));
    const needs = Math.max(0, ...incidence[q].map(i => pcm.support[i].length));
    for (const v of vertices) if (adj[v].length < degree || bounds.reach[v] < needs) add([-row[v]]);
    // Columns with identical check incidence can exchange sites. The
    // Pauli symbols stay in their original logical columns.
    const key = incidence[q].join(",");
    if (columns.has(key)) {
      let before = null;
      for (const v of vertices) {
        add(before ? [-row[v], before] : [-row[v]]);
        const prefix = fresh();
        add(before ? [-prefix, before, columns.get(key)[v]] : [-prefix, columns.get(key)[v]]);
        before = prefix;
      }
    }
    columns.set(key, row);
  }
  for (const v of vertices) {
    const occupied = data.map(row => row[v]);
    const links = members.map(row => row[v]);
    if (capacity === 1) {
      atMost(occupied.concat(links, slots.map(row => row[v])), 1);
    } else {
      atMost(links, capacity);
      const busy = fresh();
      for (const x of links) add([-x, busy]);
      // A site can host flags for several checks, never two flags for
      // the same check, and never both a flag and a group member.
      if (phi) {
        if (capacity < pcm.m) atMost(slots.map(row => row[v]), capacity);
        const flagged = fresh();
        for (const slot of slots) add([-slot[v], flagged]);
        for (const row of flagSlots) atMost(row.map(slot => slot[v]), 1);
        occupied.push(flagged);
      }
      atMost([...occupied, busy], 1);
    }
  }
  const roots = [];
  // The center of a one-, two- or three-member group is at most two
  // physical hops from every data site it controls. Add both directions
  // of this redundant implication to prune before choosing all members.
  const near = vertices.map(v => {
    const domain = new Set(adj[v]);
    for (const u of adj[v]) for (const w of adj[u]) domain.add(w);
    domain.delete(v);
    return [...domain];
  });
  for (const [i, support] of pcm.support.entries()) {
    const center = vector(), member = members[i];
    const root = phi ? vector() : center;
    const extra = vector();
    exactlyOne(center);
    if (phi) exactlyOne(root);
    roots.push(root);
    atMost(extra, request.bridge_qubits);
    for (const slot of flagSlots[i]) exactlyOne(slot);
    for (const v of vertices) {
      const possible = bounds.centerCapacity[v] >= support.length;
      if (!possible) add([-center[v]]);
      if (near[v].length * 2 < hw.N) {
        const centers = near[v].filter(w => bounds.centerCapacity[w] >= support.length).map(w => center[w]);
        for (const q of support) {
          add([-data[q][v], ...centers]);
          if (possible) add([-center[v], ...near[v].map(w => data[q][w])]);
        }
      }
      add([-center[v], member[v]]);
      add([-member[v], center[v], extra[v]]);
      add([-member[v], center[v], ...nearby(center, v)]);
      const neighbors = nearby(member, v);
      for (const q of support) add([-data[q][v], ...neighbors]);
      if (phi) {
        add([-root[v], member[v]]);
        const parents = nearby(root, v);
        for (const slot of flagSlots[i]) add([-slot[v], ...parents]);
      }
    }
  }
  return { data, members, roots, potential, flagSlots, variables: next, clauses };
}

function decode(sat, hw, pcm, request, { data, members, roots, potential, flagSlots }) {
  const { vertices, hard } = hw;
  const phi = request.flags_per_ancilla || 0;
  const pick = row => row.findIndex(x => sat.value(x));
  const placement = data.map(pick);
  const connected = (a, b) => {
    const key = edgeKey(a, b);
    return hard.has(key) || (potential.has(key) && sat.value(potential.get(key)));
  };
  const routes = pcm.support.map((s, i) => route(vertices.filter(v => sat.value(members[i][v])),
    pick(roots[i]), s.map(q => placement[q]), connected, phi > 0));
  const flags = flagSlots.map(row => row.map(pick));
  return { status: "found", layout: layoutForRoutes(hw, pcm, request, placement, routes, flags) };
}

// Bound the total size of paused formulas on the shared WASM heap.
// These are counts, not bytes. Learned clauses are managed by CaDiCaL.
const PAUSED_VARIABLES = 512 * 1024;
const MIN_STATE_COST = PAUSED_VARIABLES / 32;

// One pool per request. The parsed PCM is the identity of a fixed formula
// within this hardware, geometry and set of resource constraints.
export function bridgeSatSearch(hw, request, bounds, createSolver, capacity = PAUSED_VARIABLES) {
  const paused = new Map();
  const stats = { encodings: 0, incomplete: 0, solves: 0, resumed: 0, uncached: 0, evicted: 0, peak: 0 };
  let used = 0;

  function remove(pcm, state) {
    paused.delete(pcm);
    used -= state.cost;
    state.sat.dispose();
  }

  function pause(pcm, state) {
    // Prefer more resumable searches over a few very large instances.
    // A displaced PCM stays in the retry queue with its original rank.
    if (used + state.cost > capacity) {
      let largest;
      for (const entry of paused) {
        if (entry[1].cost > (largest?.[1].cost ?? state.cost)) largest = entry;
      }
      if (!largest) {
        stats.uncached++;
        return;
      }
      remove(...largest);
      stats.evicted++;
    }
    paused.set(pcm, state);
    used += state.cost;
    stats.peak = Math.max(stats.peak, paused.size);
  }

  function solve(pcm, deadline) {
    if (request.css && !pcm.css) return { status: "none" };
    if (performance.now() >= deadline) return { status: "timeout" };
    let state = paused.get(pcm);
    const resume = !!state;
    if (resume) {
      paused.delete(pcm);
      used -= state.cost;
    } else {
      state = { sat: createSolver() };
    }
    const { sat } = state;
    try {
      state.deadline = deadline;
      if (!resume) {
        sat.setTerminate(() => performance.now() >= state.deadline);
        stats.encodings++;
        state.formula = encode(sat, hw, pcm, request, bounds, deadline);
        // Up to 32 paused solvers, 512K variables, and 2M original clauses.
        const { variables, clauses } = state.formula;
        state.cost = Math.max(MIN_STATE_COST, variables, Math.ceil(clauses / 4));
      }
      if (performance.now() < deadline) {
        stats.solves++;
        if (state.started) stats.resumed++;
        state.started = true;
        const answer = sat.solve();
        if (answer === "satisfiable") return decode(sat, hw, pcm, request, state.formula);
        if (answer === "unsatisfiable") return { status: "none" };
        if (performance.now() < deadline) return { status: "interrupted" };
      }
      // A cooperative timeout leaves CaDiCaL reusable. Keep the native
      // solver, including learned clauses, with its original model map.
      pause(pcm, state);
      return { status: "timeout" };
    } catch (e) {
      if (e !== timedOut) throw e;
      // A prefix of the CNF cannot be used to decide a placement.
      stats.incomplete++;
      return { status: "timeout" };
    } finally {
      if (!paused.has(pcm)) sat.dispose();
    }
  }

  function prune(keep) {
    for (const [pcm, state] of paused) {
      if (keep?.has(pcm)) continue;
      remove(pcm, state);
    }
  }
  return { solve, stats, prune, dispose: () => prune() };
}

export function solveBridge(hw, pcm, request, bounds, createSolver, deadline) {
  return bridgeSatSearch(hw, request, bounds, createSolver, 0).solve(pcm, deadline);
}

export function bridgeTimeout(error) {
  return error === timedOut;
}
