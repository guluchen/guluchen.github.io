"""Exhaustively reach every physical single-location fault of the adaptive policy.

Run with normal Python assertions enabled. No random sampling. The oracle
below supplies only the outcome of a check that the actual decoder asked for.
"""

import json
from collections import Counter, defaultdict
from functools import cache

from circuits import (
    FIRST,
    FORMS,
    TESTS,
    check_all,
    count2,
    encode,
    name,
    parity,
    raw_bits,
    test_events,
    unroll,
)
from decoder import advance, decide, primary, start, step
from model import (
    GROUP,
    LEADER,
    SINGLE,
    SMALL,
    bits,
    errors,
    events,
    reduced,
    short,
    show,
    syn,
    weight,
)

if not __debug__:
    raise RuntimeError("Use Python without -O")


@cache
def transition(st, k, s, b):
    return advance(st, k, s, b)


@cache
def follow(mode, s, f, true_t):
    st = start(mode, s, f)
    replies = []
    while True:
        k, C = decide(st)
        if not k:
            return tuple(replies), C
        assert len(replies) < 16
        y = parity(k, true_t)
        st = transition(st, k, y, 0)
        replies.append((k, y, 0))


@cache
def after_probe_fault(mode, u, position, y, b, t):
    s = encode(mode, u)
    st = start(mode, s, 0)
    trace = []
    while True:
        k, C = decide(st)
        if not k:
            assert len(trace) > position
            return tuple(trace), C
        assert len(trace) < 16
        if len(trace) < position:
            a, flags = parity(k, u), 0
        elif len(trace) == position:
            a, flags = y, b
        else:
            a, flags = parity(k, t), 0
        st = transition(st, k, a, flags)
        trace.append((k, a, flags))


def cost(mode, trace):
    circuits = [FIRST[mode]] + [TESTS[k] for k, _, _ in trace]
    return sum(c[-1].tick for c in circuits), sum(count2(c) for c in circuits)


def stats(c):
    return {
        "count": sum(c.values()),
        "max": max(c),
        "mean": round(sum(x * n for x, n in c.items()) / sum(c.values()), 4),
        "histogram": dict(sorted(c.items())),
    }


def counts(mode):
    case_counts = Counter()
    fault_counts = Counter()
    samples = Counter()
    worst = {}
    nices = {}
    costs = defaultdict(Counter)
    seen = set()
    old_oracle = defaultdict(set)
    old_only = defaultdict(set)
    observed = defaultdict(set)

    def check(u, loc, s, f, e, result, fault=None):
        trace, C = result
        total, gates = cost(mode, trace)
        faulted = fault is not None
        group = ("ideal" if not u else "input") if not faulted else ("probe" if loc else "first")
        case_counts[group] += 1
        if faulted:
            fault_counts[fault.op] += 1
        t = u ^ syn(e)
        residual = t ^ syn(C)
        # Criterion 2. All incoming syndrome sectors including multi-error ones.
        assert residual in SMALL if faulted else residual == 0
        if not faulted and u in SMALL:
            assert LEADER[u] ^ C in GROUP
        if faulted and u == 0:
            # Criterion 1 checks the logical class, not just the syndrome.
            assert (e ^ C ^ LEADER[residual]) in GROUP
            if s or f or any(y or b for k, y, b in trace):
                assert e ^ C in GROUP
            samples["clean_fault_exact" if e ^ C in GROUP else "clean_fault_one"] += 1
        if not faulted and u in SMALL and u:
            costs["single_input_probes"][len(trace)] += 1
        if faulted and u == 0:
            costs["clean_fault_ticks"][total] += 1
            costs["clean_fault_probes"][len(trace)] += 1
        costs["all_ticks"][total] += 1
        costs["all_probes"][len(trace)] += 1
        costs["all_two_qubit"][gates] += 1
        record = (s, f, trace)
        if record not in seen:
            seen.add(record)
            raw = raw_bits(mode, s, f)
            actual = step(mode, raw, trace)
            assert actual["action"] == "frame" and actual["frame"] == show(C)
            assert (actual["ticks"], actual["two_qubit"]) == (total, gates)
            if total > worst.get("ticks", 0):
                worst.update(
                    ticks=total,
                    two_qubit=gates,
                    input=bits(u),
                    first=raw,
                    replies=[[name(k), y, b] for k, y, b in trace],
                    frame=short(C),
                    fault=None if not faulted else fault.label(),
                    fault_probe=loc,
                )
            if u == 0 and faulted and f and weight(C) > 1 and "hook" not in nices:
                nices["hook"] = [
                    raw,
                    fault.label(),
                    short(e),
                    [(name(k), y, b) for k, y, b in trace],
                    short(C),
                ]

    all_first = events(FIRST[mode])
    for u in range(64):
        ideal = encode(mode, u)
        clean = follow(mode, ideal, 0, u)
        check(u, 0, ideal, 0, 0, clean)
        # Every potential first fault after the first pass must lie on this
        # very syndrome's no-fault path. All subsequent measurements are real
        # but noiseless under the total single-fault assumption.
        for position, (k, _, _) in enumerate(clean[0]):
            for fault, (a, b, e) in test_events(k):
                y = a ^ parity(k, u)
                result = after_probe_fault(mode, u, position, y, b, u ^ syn(e))
                check(u, position + 1, ideal, 0, e, result, fault)
        for fault, (a, b, e) in all_first:
            s = ideal ^ a
            result = follow(mode, s, b, u ^ syn(e))
            check(u, 0, s, b, e, result, fault)
            if not u:
                old_oracle[b, syn(e)].add(reduced(e))
                old_only[syn(e)].add(reduced(e))
                observed[s, b].add(reduced(e))
    for e in SINGLE:
        x = encode(mode, syn(e))
        old_oracle[0, syn(e)].add(reduced(e))
        old_only[syn(e)].add(reduced(e))
        observed[x, 0].add(reduced(e))
    assert (
        case_counts["first"] == 64 * len(all_first)
        and case_counts["ideal"] + case_counts["input"] == 64
    )
    return {
        "mode": mode,
        "primary_depth": FIRST[mode][-1].tick,
        "primary_two_qubit": count2(FIRST[mode]),
        "primary_faults": len(all_first),
        "reachable_records": len(seen),
        "cases": dict(case_counts),
        "total": sum(case_counts.values()),
        "fault_types": dict(fault_counts),
        "input_clean": dict(samples),
        "worst": worst,
        "examples": nices,
        "signatures": {
            key: [len(D), sum(len(x) > 1 for x in D.values())]
            for key, D in [
                ("initial", observed),
                ("terminal_only", old_only),
                ("flag_terminal", old_oracle),
            ]
        },
        "costs": {k: stats(v) for k, v in costs.items()},
    }


def verify():
    check_all()
    assert all(syn(e) or e in GROUP for w in (1, 2) for e in errors(w))
    assert any(not syn(e) and e not in GROUP for e in errors(3))
    out = {}
    for mode in FIRST:
        n = len(FORMS[mode])
        for s in range(1 << n):
            for f in range(1 << n):
                raw = raw_bits(mode, s, f)
                assert unroll(mode, raw) == (s, f)
                if f.bit_count() > 1:
                    assert (s, f) not in primary(mode)
        out[mode] = counts(mode)
    return out


if __name__ == "__main__":
    print(json.dumps(verify(), ensure_ascii=False, indent=2))
