export const edgeKey = (u, v) => u < v ? u + ":" + v : v + ":" + u;

// parseGraphEl has already validated the input. Graph JSON contains hard
// edges only. Reconstruct potential couplers without confusing IDs and indices.
export function hardware(graph, el = "") {
  const ids = graph.vertices;
  const index = new Map(ids.map((id, i) => [id, i]));
  const adj = ids.map(() => new Set());
  const hard = new Set(), groups = [];
  function add(a, b) {
    const u = index.get(a), v = index.get(b);
    if (u == null || v == null || u === v) throw new Error("Invalid bridge coupling.");
    adj[u].add(v);
    adj[v].add(u);
    return edgeKey(u, v);
  }
  for (const [a, b] of graph.edges) hard.add(add(a, b));
  for (const raw of el.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !/\||\sor\s/i.test(line)) continue;
    const parts = line.replace(/^(amo|mutex|any)\s+/i, "").split(/\||\s+or\s+/i);
    const edges = new Set(parts.filter(s => s.trim()).map(s => add(...s.trim().split(/\s+/).map(Number))));
    groups.push([...edges].filter(key => !hard.has(key)));
  }
  if (graph.placement_degrees?.some((d, v) => d !== adj[v].size)) {
    throw new Error("Bridge couplers do not match the parsed hardware graph.");
  }
  const vertices = Array.from({ length: ids.length }, (_, i) => i);
  return { ids, vertices, hard, groups, adj: adj.map(s => [...s]), N: ids.length };
}
