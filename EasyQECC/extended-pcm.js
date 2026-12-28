// The legacy download library includes matrices larger than Studio's
// analysis and route formats. A larger chip does not raise their limits.
export async function placementIndexRows(asset, name) {
  const index = await (await asset("place-" + name + ".json")).json();
  return index.filter(code => code.n <= 255 && code.m <= 256);
}

// The normal 4–6 searches need no extra data. Higher-weight catalogue files
// are partitioned by both n and maximum check weight. The last band selected
// can straddle either limit, so always enforce the exact request afterwards.
export async function extendedIndexes(asset, maxN, maxWeight, planar = false) {
  const jobs = [];
  let minN = 7;
  for (const n of [32, 64, 128, 255]) {
    if (minN > maxN) break;
    let minWeight = 7;
    for (const w of [8, 10, 16, 32]) {
      if (minWeight > Math.min(n, maxWeight, maxN)) break;
      const path = "extended/n" + n + "-w" + w + ".json";
      jobs.push(asset(path).then(response => response.json()).then(index =>
        index.filter(code => code.n <= maxN && code.weight <= maxWeight && (!planar || code.planar))));
      minWeight = w + 1;
    }
    minN = n + 1;
  }
  return Promise.all(jobs);
}

// Share a pack across attempts within one solve. The legacy catalogue still
// uses individual, directly downloadable .pcm files.
export function matrixReader(asset) {
  const packs = new Map();
  return async code => {
    if (code.pack == null) return (await asset("matrices/" + encodeURIComponent(code.id) + ".pcm")).text();
    if (!Number.isSafeInteger(code.pack) || code.pack < 0) throw Error("Invalid PCM pack number.");
    if (!packs.has(code.pack)) {
      const response = await asset("extended/pack-" + code.pack + ".json");
      packs.set(code.pack, await response.json());
    }
    const text = packs.get(code.pack)[code.id];
    if (typeof text !== "string") throw Error("Missing packed matrix for " + code.id + ".");
    return text;
  };
}
