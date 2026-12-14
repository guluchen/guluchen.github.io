"""Build the best-first PCM indexes for EasyQECC's placement degree limits."""
from collections import Counter
from fractions import Fraction
from itertools import combinations
import json
from pathlib import Path

pcm = Path(__file__).resolve().parents[1] / "EasyQECC/pcm"
catalog = json.loads((pcm / "catalog.json").read_text())
entries = []
for row in catalog:
    weight = row["weight"]
    if weight not in (4, 5, 6):
        continue
    payload = (pcm / "matrices" / f"{row['id']}.pcm").read_bytes()
    supports = [
        sum(1 << i for i, pauli in enumerate(line) if pauli != ord("I"))
        for line in payload.splitlines()
        if line and not line.startswith(b"#")
    ]
    checks = [(support, support.bit_count()) for support in supports]
    counts = Counter(size for _, size in checks)
    overlaps = set()
    for (left, left_size), (right, right_size) in combinations(checks, 2):
        common = (left & right).bit_count()
        if common:
            overlaps.add((min(left_size, right_size), max(left_size, right_size), common))
    if max(counts) != weight:
        raise ValueError(f"wrong maximum check weight for {row['id']}")
    entries.append({
        "id": row["id"], "n": row["n"], "k": row["k"], "d": row["d"],
        "weight": weight, "type": row["type"], "m": sum(counts.values()),
        "checksAtLeast": [sum(count for w, count in counts.items() if w >= threshold)
                          for threshold in range(1, weight + 1)],
        "checkOverlaps": sorted(overlaps),
    })

entries.sort(key=lambda row: (-Fraction(row["k"] * row["d"] ** 2, row["n"]), row["id"]))
for name, weights in (("weight-4", {4}), ("weight-4-5", {4, 5}), ("weight-4-6", {4, 6})):
    index = [entry for entry in entries if entry["weight"] in weights]
    lines = ",\n".join(json.dumps(entry, separators=(",", ":")) for entry in index)
    (pcm / f"place-{name}.json").write_text(f"[\n{lines}\n]\n")
    print(f"{name}: {len(index)} matrices")
