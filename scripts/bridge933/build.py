"""Compile the seven-check controller using only operations allowed by each cap.

Run 'python3 -B scripts/bridge933/build.py' in the Pages repo. No network or
external packages are required. The hardware embedding is solved at runtime.
"""
import json
from functools import cache
from hashlib import sha256
from pathlib import Path

import decoder
from circuits import (
    BASE, FIRST, FORMS, PROBES, TESTS, check_all, count2, flag_n, name,
    obs_order, raw_bits,
)
from model import ROWS, WIRES, product_op, show
from verify import counts, follow, after_probe_fault

SITE = Path(__file__).resolve().parents[2] / "EasyQECC"


def gates(circuit, forms):
    return [
        [g.tick, name(forms[g.i - 1]), g.op, WIRES.index(g.a),
         WIRES.index(g.b) if g.b >= 0 else -1, g.role]
        for g in circuit
    ]


def compile_policy(limit):
    # A single spare bridge cannot execute the three-member S2*S5 probe.
    decoder.PROBES = tuple(k for k in PROBES if flag_n(k) <= limit)
    for f in (decoder.plan, decoder.distinguish, decoder.cover, follow, after_probe_fault):
        f.cache_clear()
    stats = counts("seven")
    nodes = []
    ids = {}

    @cache
    def emit(state):
        k, correction = decoder.decide(state)
        if k:
            assert k in decoder.PROBES
            edges = []
            for y in (0, 1):
                for flags in range(1 << flag_n(k)):
                    try:
                        child = decoder.advance(state, k, y, flags)
                    except decoder.ImpossibleHistory:
                        edges.append(-1)
                    else:
                        edges.append(emit(child))
            result = tuple(edges)
        else:
            result = show(correction)
        item = (name(k), decoder.classification(state), len(state.candidates), result)
        if item not in ids:
            ids[item] = len(nodes)
            nodes.append(item)
        return ids[item]

    # Flags precede syndromes at every column in the primary circuit.
    assert [(g.i, g.role) for g in obs_order("seven")] == [
        (i, role) for i in range(1, 8) for role in ("f", "s")
    ]
    roots = {raw_bits("seven", s, f): emit(st)
             for (s, f), st in sorted(decoder.primary("seven").items())}
    checks = stats["costs"]["all_probes"]["max"]
    print(f"{limit} extra per check, {stats['total']} cases, "
          f"{stats['reachable_records']} histories, at most {checks} probes")
    return {"roots": roots, "nodes": nodes, "maxProbes": checks,
            "cases": stats["total"], "histories": stats["reachable_records"]}


def main():
    if not __debug__:
        raise RuntimeError("Leave assertions enabled for verification")
    check_all()
    assert [name(k) for k in BASE] == [f"S{i}" for i in range(1, 7)]
    program = {
        "rows": ROWS,
        "checks": [name(k) for k in FORMS["seven"]],
        "primary": gates(FIRST["seven"], FORMS["seven"]),
        "tests": {name(k): {"pauli": show(product_op(k)), "time": c[-1].tick,
                            "twoQubit": count2(c), "flags": flag_n(k),
                            "ops": gates(c, [k])} for k, c in TESTS.items()},
        "controllers": {limit: compile_policy(limit) for limit in (1, 2)},
    }
    payload = json.dumps(program, ensure_ascii=False, separators=(",", ":")) + "\n"
    path = SITE / "bridge-933.json"
    path.write_text(payload, encoding="utf-8")
    print(path.name, sha256(payload.encode()).hexdigest())


if __name__ == "__main__":
    main()
