// Product-state memory boundaries. Keep these conventions in sync with
// scripts/frontier_memory.py and scripts/synth_readout.py. No noise samples
// or solver preferences enter the basis choice.
export const bit = i => 1n << BigInt(i);
export const high = x => x.toString(2).length - 1;
export function parity(x) {
  let v = 0;
  while (x) { x &= x - 1n; v ^= 1; }
  return v;
}
export function indices(x) {
  const out = [];
  for (let i = 0; x; i++, x >>= 1n) if (x & 1n) out.push(i);
  return out;
}
function mask(items, fn) {
  let v = 0n;
  for (let i = 0; i < items.length; i++) if (fn(items[i], i)) v |= bit(i);
  return v;
}
function insert(base, x) {
  while (x) {
    const i = high(x);
    if (!base.has(i)) { base.set(i, x); return true; }
    x ^= base.get(i);
  }
  return false;
}
function pivots(words) {
  const base = new Map();
  for (const word of words) insert(base, word);
  return base;
}
export const rank = words => pivots(words).size;
export const pauliWord = row => [...row].reduce((s, a, i) =>
  s | BigInt("IXZY".indexOf(a)) << BigInt(2*i), 0n);

function kernel(rows, width) {
  const base = pivots(rows), out = [];
  const order = [...base.keys()].sort((a, b) => a-b);
  for (let i = 0; i < width; i++) if (!base.has(i)) {
    let x = bit(i);
    for (const j of order) if (parity(base.get(j) & x)) x |= bit(j);
    out.push(x);
  }
  return out;
}

export function readout({ pcm, n, k }, axes) {
  if (axes.length !== n || /[^XYZ]/.test(axes)) throw Error("Invalid product basis.");
  const off = pcm.map(row => mask(row, (q, i) => q !== "I" && q !== axes[i]));
  const on = pcm.map(row => mask(row, (q, i) => q !== "I" && q !== (axes[i] === "X" ? "Z" : "X")));
  const transposed = Array.from({ length:n }, (_, i) => mask(off, v => v & bit(i)));
  const products = kernel(transposed, pcm.length).map(m =>
    [m, indices(m).reduce((v, j) => v ^ on[j], 0n)]);
  const base = pivots(products.map(([, x]) => x));
  const checks = base.size;
  const logicals = kernel(off, n).filter(x => insert(base, x));
  if (k < 1 || logicals.length !== k) throw Error("Logical readout does not match the PCM rank.");
  return { axes, products, logicals, checks };
}

function probe(p, axes) {
  const view = readout(p, axes);
  const counts = new Map(), exact = new Map();
  let singles = 0, doubles = 0;
  for (let i = 0; i < p.n; i++) {
    const v = bit(i);
    const syndrome = mask(view.products, product => product[1] & v);
    const obs = mask(view.logicals, x => x & v);
    const key = (syndrome << BigInt(p.k)) | obs;
    if (!syndrome && obs) singles++;
    const s = counts.get(syndrome) ?? 0, e = exact.get(key) ?? 0;
    doubles += s - e;
    counts.set(syndrome, s + 1);
    exact.set(key, e + 1);
  }
  return { ...view, singles, doubles, ys:axes.split("Y").length - 1 };
}

export function pairing(a, b) {
  const different = mask(a.axes, (c, i) => c !== b.axes[i]);
  const matrix = a.logicals.map(v => mask(b.logicals, w => parity(v & w & different)));
  return rank(matrix);
}

// Local Clifford equivalents of CSS also admit two complementary sectors.
function coloring({ pcm, n }) {
  const edges = pcm.map(() => []);
  for (let i = 0; i < pcm.length; i++) for (let j = 0; j < i; j++) {
    let rel;
    for (let q = 0; q < n; q++) {
      const a = pcm[i][q], b = pcm[j][q];
      if (a === "I" || b === "I") continue;
      const d = Number(a !== b);
      if (rel != null && rel !== d) return null;
      rel = d;
    }
    if (rel != null) { edges[i].push([j, rel]); edges[j].push([i, rel]); }
  }
  const colors = [], axes = [Array(n), Array(n)];
  for (let i = 0; i < pcm.length; i++) if (colors[i] == null) {
    const todo = [[i, 0]];
    while (todo.length) {
      const [j, c] = todo.pop();
      if (colors[j] != null) { if (colors[j] !== c) return null; continue; }
      colors[j] = c;
      for (let q = 0; q < n; q++) if (pcm[j][q] !== "I") axes[c][q] = pcm[j][q];
      for (const [v, rel] of edges[j]) todo.push([v, c ^ rel]);
    }
  }
  for (let q = 0; q < n; q++) for (const c of [0, 1]) {
    axes[c][q] ??= [...(c ? "ZXY" : "XZY")].find(a => a !== axes[1-c][q]);
  }
  return axes.map(row => row.join(""));
}

function proposals(p) {
  const { n, pcm } = p, encoded = pcm.map(pauliWord);
  const basis = [...pivots(encoded).values()];
  const words = new Set();
  if (basis.length <= 10) {
    let span = [0n];
    for (const w of basis) span = span.concat(span.map(v => v ^ w));
    for (const w of span) if (w) words.add(w);
  } else {
    // Bound the pool on large imports. This only selects readout axes.
    for (let i = 0; i < encoded.length; i++) {
      const u = encoded[i];
      words.add(u);
      if (words.size >= 16000) continue;
      for (let j = 0; j < i && words.size < 16000; j++) {
        const v = u ^ encoded[j];
        words.add(v);
        for (let k = 0; k < j && words.size < 16000; k++) words.add(v ^ encoded[k]);
      }
    }
  }
  const rows = [];
  for (const w of words) if (w) {
    let row = "", gaps = 0;
    for (let i = 0; i < n; i++) {
      const c = "IXZY"[Number(w >> BigInt(2*i) & 3n)];
      row += c;
      if (c === "I") gaps++;
    }
    rows.push({ row, gaps });
  }
  const order = (a,b) => a < b ? -1 : a === b ? 0 : 1;
  const hi = rows.sort((a,b) => a.gaps - b.gaps || order(a.row, b.row)).slice(0, 192);
  const lo = rows.sort((a,b) => b.gaps - a.gaps || order(a.row, b.row)).slice(0, 120);
  const set = new Set();
  const add = row => { for (const a of "XZY") set.add(row.replaceAll("I", a)); };
  add("I".repeat(n));
  for (const row of pcm) add(row);
  for (const { row } of hi.concat(lo.slice(0,48))) add(row);
  for (const first of pcm.concat(lo.slice(0,32).map(r => r.row))) {
    const cur = [...first];
    for (const { row } of lo) if (cur.every((a,i) => a === "I" || row[i] === "I" || a === row[i])) {
      for (let q = 0; q < n; q++) if (cur[q] === "I") cur[q] = row[q];
    }
    add(cur.join(""));
  }
  return [...set].sort();
}

function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}

export function chooseReadout(p) {
  const result = (a, b, policy) => ({
    axes:[a.axes,b.axes], checks:[a.checks,b.checks], rank:pairing(a,b), policy,
    blindSingle:[a.singles,b.singles], blindDouble:[a.doubles,b.doubles],
  });
  const uniform = ["X","Z"].map(a => a.repeat(p.n));
  for (const [axes, policy] of [[uniform, "uniform"], [coloring(p), "generator_coloring"]]) {
    if (!axes) continue;
    const pair = result(...axes.map(s => probe(p,s)), policy);
    if (pair.rank === p.k && Math.min(...pair.checks) > 0 &&
        pair.checks[0]+pair.checks[1] === p.n-p.k && !pair.blindSingle.some(Boolean) &&
        !pair.blindDouble.some(Boolean)) return pair;
  }
  const probes = proposals(p).map(s => probe(p,s)).sort((a,b) =>
    Number(!a.checks)-Number(!b.checks) || a.singles-b.singles || a.doubles-b.doubles ||
    b.checks-a.checks || a.ys-b.ys || (a.axes < b.axes ? -1 : 1));
  let best;
  for (let i = 0; i < probes.length; i++) {
    const a = probes[i];
    if (best?.key[0] && (!a.checks || a.singles > -best.key[1])) break;
    for (let j = i+1; j < probes.length; j++) {
      const b = probes[j];
      if (best?.key[0] && (!b.checks || b.singles > -best.key[1])) break;
      const key = [Number(!!(a.checks && b.checks)), -Math.max(a.singles,b.singles), -a.singles-b.singles,
        -Math.max(a.doubles,b.doubles), -a.doubles-b.doubles, Math.min(a.checks,b.checks),
        a.checks+b.checks, [...a.axes].filter((v,q) => v !== b.axes[q]).length, -a.ys-b.ys];
      if ((!best || compare(key,best.key)>0) && pairing(a,b) === p.k) best = {key,a,b};
    }
  }
  if (!best) {
    // Complete the first product basis by ordinary stabilizer elimination.
    // In its local Z coordinates the off-axis parts are the X block. Keep
    // Z on pivot columns and swap X/Z on free columns. A compatible word
    // of the full stabilizer state (including the first k logicals) must
    // have X=0 on every pivot, hence X=0 everywhere. Its Z is supported
    // only on pivots and orthogonal to the X block, hence also zero.
    // This guarantees complementary logicals, but may leave no terminal
    // redundancy. Prefer any working pair from the original pool above.
    const a=probes[0];
    const off=p.pcm.map(row=>mask(row,(c,i)=>c!=="I" && c!==a.axes[i]));
    const pivot=pivots(off);
    const axes=[...a.axes].map((c,i)=>pivot.has(i)?c:c==="X"?"Z":"X").join("");
    const fallback=result(a,probe(p,axes),"pivot_completion");
    if(fallback.rank!==p.k) throw Error("Could not verify complementary logical readouts.");
    return fallback;
  }
  return result(best.a,best.b,"pcm_product_axes");
}
