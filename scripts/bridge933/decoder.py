"""Adaptive bridge decoder. No future syndrome is passed into this code.

Use step(mode, raw_bits, [(requested_form, measured_bit, flag_integer), ...]).
CLI examples:
  python3 decoder.py --raw 00000000000000
  python3 decoder.py --mode legacy --s 001000 --f 000010 --reply S5=0/0
"""

import argparse
import json
from collections import defaultdict
from functools import cache
from typing import NamedTuple

from circuits import (
    BY_NAME,
    FIRST,
    FORMS,
    INVERSE,
    PROBES,
    TESTS,
    count2,
    flag_n,
    name,
    parity,
    parse_bits,
    raw_bits,
    string,
    test_events,
    unroll,
)
from model import LEADER, SMALL, bits, compress, reduced, short, show, syn, weight


class ImpossibleHistory(ValueError):
    """A syntactically valid history with no single-fault explanation."""


class State(NamedTuple):
    # h is a possible fault-free syndrome, or -1 if a fault has been witnessed.
    # For each possible true syndrome t, remember the unique recovery class
    # if the input may have been clean and a fault occurred, otherwise -1.
    h: int
    candidates: tuple


def freeze(h, rows):
    merged = {}
    for t, e in rows:
        if e != -1:
            if syn(e) != t or merged.get(t, -1) not in (-1, e):
                raise ValueError("Incompatible corrections for a clean input")
            merged[t] = e
        else:
            merged.setdefault(t, -1)
    if h != -1:
        merged.setdefault(h, -1)
    if not merged:
        raise ImpossibleHistory("Impossible record under the single-fault model. Hold the frame.")
    return State(h, tuple(sorted(merged.items())))


@cache
def primary(mode):
    """All first-pass hypotheses, built once from physical single faults."""
    cases = defaultdict(list)
    ideal = INVERSE[mode]
    for delta, flags, e in sorted(compress(FIRST[mode])):
        for obs, u in ideal.items():
            cases[obs ^ delta, flags].append((u ^ syn(e), e if u == 0 else -1))
    for x, h in ideal.items():
        cases[x, 0].append((h, -1))
    return {
        key: freeze(ideal.get(key[0], -1) if not key[1] else -1, rows)
        for key, rows in cases.items()
    }


def start(mode, s, f):
    if mode not in FORMS or (s, f) not in primary(mode):
        raise ImpossibleHistory(
            "Impossible first pass under the single-fault model. Hold the frame."
        )
    return primary(mode)[s, f]


@cache
def local_events(k):
    return frozenset((a, b, reduced(e)) for _, (a, b, e) in test_events(k))


def advance(st, k, y, flags):
    """Keep old-fault hypotheses, then add faults in THIS real probe only
    when the entire previous history could have been fault-free.
    """
    if k not in TESTS or y not in (0, 1) or not 0 <= flags < (1 << flag_n(k)):
        raise ValueError("Invalid check, bit or flag width")
    rows = []
    h, belief = st
    if not flags:
        rows.extend((t, e) for t, e in belief if parity(k, t) == y)
    if h != -1:
        delta = parity(k, h) ^ y
        rows.extend(
            (h ^ syn(e), e if h == 0 else -1)
            for a, b, e in local_events(k)
            if (a, b) == (delta, flags)
        )
        if delta or flags:
            h = -1
    return freeze(h, rows)


def unsafe(st):
    """Differences requiring a probe while a matching fault-free path exists.
    Any incoming sector must end within a single error of the codespace.
    Additionally, correct every clean-input event exactly if initially visible.
    """
    h = st.h
    return frozenset(
        h ^ t
        for t, e in st.candidates
        if (h ^ t) not in SMALL or (h != 0 and e != -1 and e != LEADER[h])
    )


# Each bitset contains all frame syndromes leaving at most a weight-one
# residual on the corresponding possible incoming sector after a fault.
ACCEPT = tuple(sum(1 << (t ^ d) for d in SMALL) for t in range(64))


def common_frame(pool):
    """Once a fault is certain, need not distinguish sectors that agree
    on a safe recovery. Preserve the logical state exactly on all clean
    inputs. When none fit, only the distance to the codespace is bounded.
    """
    clean = {e for t, e in pool if e != -1}
    if len(clean) > 1:
        return None
    if clean:
        C = next(iter(clean))
        return C if all(t ^ syn(C) in SMALL for t, e in pool) else None
    allowed = (1 << 64) - 1
    for t, e in pool:
        allowed &= ACCEPT[t]
        if not allowed:
            return None
    choices = []
    while allowed:
        b = allowed & -allowed
        u = b.bit_length() - 1
        choices.append(((u, -1) not in pool, weight(LEADER[u]), LEADER[u]))
        allowed ^= b
    return min(choices)[2]


@cache
def distinguish(pool):
    """Exact minimax depth on deterministic branches after a known fault."""
    C = common_frame(pool)
    if C is not None:
        return 0, 0, 0, 0, C
    options = []
    for k in PROBES:
        a = tuple((t, e) for t, e in pool if parity(k, t))
        if not a or len(a) == len(pool):
            continue
        b = tuple((t, e) for t, e in pool if not parity(k, t))
        u, v = distinguish(a), distinguish(b)
        duration = TESTS[k][-1].tick
        options.append(
            (
                duration + max(u[0], v[0]),
                duration * len(pool) + u[1] + v[1],
                count2(TESTS[k]) * len(pool) + u[2] + v[2],
                k,
                None,
            )
        )
    return min(options)


@cache
def cover(diffs):
    """Exact minimum-duration cover for a path with no discrepancy."""
    if not diffs:
        return 0, 0, ()
    options = []
    for k in PROBES:
        remain = frozenset(d for d in diffs if not parity(k, d))
        if len(remain) == len(diffs):
            continue
        time, gates, rest = cover(remain)
        options.append((time + TESTS[k][-1].tick, gates + count2(TESTS[k]), (k,) + rest))
    return min(options)


@cache
def plan(st):
    """Prioritize minimum matched-path duration, then worst branch depth.
    The two sums are deterministic tie-breakers, not a noise prior.
    """
    if st.h == -1:
        return distinguish(st.candidates)
    bad = unsafe(st)
    if not bad:
        return 0, 0, 0, 0, LEADER[st.h]
    minimum = cover(bad)[0]
    options = []
    for k in PROBES:
        duration = TESTS[k][-1].tick
        remain = frozenset(t for t in bad if not parity(k, t))
        if remain == bad or duration + cover(remain)[0] != minimum:
            continue
        children = []
        for y in (0, 1):
            for f in range(1 << flag_n(k)):
                try:
                    child = advance(st, k, y, f)
                except ImpossibleHistory:
                    continue
                children.append(plan(child))
        options.append(
            (
                duration + max(x[0] for x in children),
                duration * len(st.candidates) + sum(x[1] for x in children),
                count2(TESTS[k]) * len(st.candidates) + sum(x[2] for x in children),
                k,
                None,
            )
        )
    return min(options)


def decide(st):
    """Return (next form, frame). A zero form denotes termination."""
    return plan(st)[3:]


def classification(st):
    h, pool = st
    if h == -1:
        return "fault" if any(e != -1 for t, e in pool) else "outside"
    if h not in SMALL and not any(e != -1 for t, e in pool):
        return "outside"
    return "consistent"


def step(mode, record, replies=()):
    """Request one new check or return a logical-order Pauli-frame update.

    record is in acquisition order. replies are (form, s, f) integer triples
    in the requested order. For S2·S5, f = 2*F(v48) + F(v111).
    """
    s, f = unroll(mode, record)
    st = start(mode, s, f)
    ticks = FIRST[mode][-1].tick
    gates = count2(FIRST[mode])
    for k, y, b in replies:
        expected, _ = decide(st)
        if k != expected or not k:
            raise ValueError("Unexpected or extra measurement. Hold the frame.")
        st = advance(st, k, y, b)
        ticks += TESTS[k][-1].tick
        gates += count2(TESTS[k])
    k, frame = decide(st)
    out = {
        "mode": mode,
        "s": string(mode, s),
        "f": string(mode, f),
        "status": classification(st),
        "ticks": ticks,
        "two_qubit": gates,
        "possible_syndromes": len(st.candidates),
    }
    if k:
        return dict(out, action="measure", next_check=name(k), form=bits(k), flag_bits=flag_n(k))
    return dict(
        out, action="frame", frame=show(frame), update=short(frame), frame_syndrome=bits(syn(frame))
    )


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=FORMS, default="seven")
    parser.add_argument("--raw", help="all primary bits in time order")
    parser.add_argument("--s", help="primary syndrome field in the documented order")
    parser.add_argument("--f", help="primary flags, same order")
    parser.add_argument("--reply", action="append", default=[], help="e.g. S5=0/0, S2*S5=1/01")
    args = parser.parse_args()
    try:
        n = len(FORMS[args.mode])
        if args.raw is not None:
            if args.s is not None or args.f is not None:
                raise ValueError("Supply --raw or both --s and --f")
            r = args.raw
        else:
            r = raw_bits(args.mode, parse_bits(args.s, n), parse_bits(args.f, n))
        replies = []
        for text in args.reply:
            label, data = text.split("=")
            k = BY_NAME[label.replace("*", "·")]
            y, b = data.split("/")
            replies.append((k, parse_bits(y, 1), parse_bits(b, flag_n(k))))
        out = step(args.mode, r, replies)
        print(json.dumps(out, ensure_ascii=False, indent=2))
    except (ValueError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    cli()
