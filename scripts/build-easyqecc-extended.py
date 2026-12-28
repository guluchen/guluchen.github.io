"""Rebuild the optional weight >= 7 Auto PCM data from a QEC Challenge checkout.

Use Python >= 3.10 and NetworkX. At the repository root, run
  python scripts/build-easyqecc-extended.py /path/to/qldpc-challenge
with that checkout at f7e24726b77b5443f3eb35654bc438c8c2eec6e9 (Apache 2.0).
The digest pins all selected documents and their exact-distance certificates.
A sparse checkout containing those same file pairs is also supported.
"""
import argparse
from collections import Counter, defaultdict
from fractions import Fraction
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path

import networkx as nx

SOURCE_HASH = "a634ac9be1e0679e9699a585846f20b820fdf49a437e00b210c64efe089ff8a1"
N_LIMITS = (32, 64, 128, 255)
W_LIMITS = (8, 10, 16, 32)
PACK_BYTES = 192 * 1024


def rows_of(code):
    def mask(indices):
        if len(set(indices)) != len(indices) or any(
            type(q) is not int or q < 0 or q >= code["n"] for q in indices
        ):
            raise ValueError("Invalid qubit indices")
        return sum(1 << q for q in indices)

    checks = code["checks"]
    if code["code_type"] == "CSS":
        return [(mask(row), 0) for row in checks["X"]] + [(0, mask(row)) for row in checks["Z"]]
    if code["code_type"] == "stabilizer":
        return [(mask(r["X"]), mask(r["Z"])) for r in checks["S"]]
    raise ValueError("Unknown check format")


def details(key, code, rows, weight):
    n, k, d = code["n"], code["k"], code["distance"]["d"]
    kind, authors = code["code_type"], ", ".join(code["provenance"]["authors"])
    if not authors or "\n" in authors or "\r" in authors:
        raise ValueError("Invalid attribution for " + key)
    if all(not x or not z for x, z in rows) != (kind == "CSS"):
        raise ValueError("Invalid code type for " + key)
    text = [
        f"# [[{n},{k},{d}]] | maximum check weight {weight} | {kind}",
        f"# QEC Challenge {key} https://qecchallenge.com/codes/{key}.html",
        "# Exact distance evidence QEC Challenge certificate",
        f"# QEC Challenge attribution {authors}",
        "# Original checks exported to Pauli strings under Apache License 2.0.",
    ]
    # Work on symplectic rows for commutation and rank. Use the union of the
    # two supports for hardware constraints, with Y occupying one contact.
    pivots, supports, columns = {}, [], Counter()
    graph = nx.Graph()
    for j, (x, z) in enumerate(rows):
        word = x | (z << n)
        if not word:
            raise ValueError("Empty check in " + key)
        while word:
            top = word.bit_length()
            if top not in pivots:
                pivots[top] = word
                break
            word ^= pivots[top]
        support = x | z
        supports.append((support, support.bit_count()))
        row = ["I"] * n
        while support:
            bit = support & -support
            q = bit.bit_length() - 1
            row[q] = "IXZY"[bool(x & bit) + 2 * bool(z & bit)]
            columns[q] += 1
            graph.add_edge(q, n + j)
            support ^= bit
        text.append("".join(row))
    if n - len(pivots) != k:
        raise ValueError("Inconsistent logical dimension for " + key)
    if any(((x & b) ^ (z & a)).bit_count() % 2 for (x, z), (a, b) in combinations(rows, 2)):
        raise ValueError("Noncommuting checks in " + key)
    overlaps = set()
    for (a, wa), (b, wb) in combinations(supports, 2):
        if a & b:
            overlaps.add((min(wa, wb), max(wa, wb), (a & b).bit_count()))
    counts = Counter(w for _, w in supports)
    planar = graph.number_of_edges() <= 2 * len(graph) - 4 and nx.check_planarity(graph)[0]
    info = dict(id=key, n=n, k=k, d=d, type=kind, m=len(rows), weight=weight,
                maxColumn=max(columns.values()), planar=planar,
                checksAtLeast=[sum(c for w, c in counts.items() if w >= t)
                               for t in range(1, weight + 1)], checkOverlaps=sorted(overlaps))
    return info, "\n".join(text) + "\n"


def partitions(source):
    digest = sha256()
    groups = defaultdict(list)
    for path in sorted((source / "certs").glob("*.json"), key=lambda p: p.stem):
        cert_bytes = path.read_bytes()
        cert = json.loads(cert_bytes)
        if cert.get("d_exact") is not True:
            continue
        data = (source / "codes" / path.name).read_bytes()
        code = json.loads(data)
        if code["n"] > 255 or cert["d"] != code["distance"]["d"]:
            continue
        rows = rows_of(code)
        weight = max((x | z).bit_count() for x, z in rows)
        if weight < 7:
            continue
        digest.update(data)
        digest.update(cert_bytes)
        if len(rows) > 256:  # Browser placement and project import limit.
            continue
        n_band = next(limit for limit in N_LIMITS if code["n"] <= limit)
        w_band = next(limit for limit in W_LIMITS if weight <= limit)
        groups[n_band, w_band].append(details(path.stem, code, rows, weight))
    if digest.hexdigest() != SOURCE_HASH:
        raise ValueError("The high-weight source data differ from the pinned QEC Challenge snapshot.")
    return groups


def compact(item):
    return json.dumps(item, separators=(",", ":"), ensure_ascii=False)


def write(groups, out):
    out.mkdir(exist_ok=True, parents=True)
    sequence = 0
    for size in N_LIMITS:
        for weight in W_LIMITS:
            bucket = groups[size, weight]
            index, packed, used = [], [], 0
            for info, text in sorted(bucket, key=lambda pair: (pair[0]["n"], pair[0]["id"])):
                line = compact(info["id"]) + ":" + compact(text)
                if packed and used + len(line.encode()) > PACK_BYTES:
                    (out / f"pack-{sequence}.json").write_text("{\n" + ",\n".join(packed) + "\n}\n")
                    sequence += 1
                    packed, used = [], 0
                packed.append(line)
                used += len(line.encode()) + 2
                index.append(dict(info, pack=sequence))
            if packed:
                (out / f"pack-{sequence}.json").write_text("{\n" + ",\n".join(packed) + "\n}\n")
                sequence += 1
            index.sort(key=lambda c: (-Fraction(c["k"] * c["d"] ** 2, c["n"]), c["id"]))
            lines = ",\n".join(map(compact, index))
            (out / f"n{size}-w{weight}.json").write_text("[\n" + lines + "\n]\n")
            print(f"n through {size}, weight through {weight}: {len(index)}")
    print(f"{sum(map(len, groups.values()))} matrices in {sequence} packs")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path,
                        default=Path(__file__).resolve().parents[1] / "EasyQECC" / "pcm" / "extended")
    args = parser.parse_args()
    write(partitions(args.source), args.output)
