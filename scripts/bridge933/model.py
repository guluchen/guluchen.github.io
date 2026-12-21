"""Pauli propagation on the actual occupied Trihex-36 wires. Python 3.10+.

All check numbers are 1-based. A six-bit field has S1 in its high bit.
One data Pauli is an unsigned 18-bit integer, q1 at bits 0-1. Each digit
is I, X, Z, Y in that order. Multiplication modulo phase is XOR.
"""

import csv
import json
from collections import Counter
from functools import cache
from itertools import combinations, product
from pathlib import Path
from typing import NamedTuple

HERE = Path(__file__).resolve().parent
P = "IXZY"
CHECKS = tuple(range(1, 7))
SPEC = json.loads((HERE / "witness.json").read_text())
DATA = tuple(SPEC["data"])
ANC = (47, 48, 111)
WIRES = DATA + ANC
ROWS = tuple(x for x in (HERE.parents[1] / "EasyQECC/pcm/matrices/9-3-3.pcm").read_text().splitlines() if x and x[0] != "#")
EDGES = {
    tuple(sorted(map(int, x.split())))
    for x in (HERE.parents[1] / "EasyQECC/graphs/trihex-36.el").read_text().splitlines()
    if x.strip() and x[0] != "#"
}


def mask(i):
    return 1 << (6 - i)


def bit(s, i):
    return int(bool(s & mask(i)))


def bits(s):
    return f"{s:06b}"


def pack(digits):
    return sum(x << (2 * j) for j, x in enumerate(digits))


def pauli(s):
    return pack(map(P.index, s))


def show(e):
    return "".join(P[(e >> (2 * j)) & 3] for j in range(9))


def short(e):
    return " ".join(p + str(j) for j, p in enumerate(show(e), 1) if p != "I") or "I"


def weight(e):
    return ((e | (e >> 1)) & 0x15555).bit_count()


STABS = tuple(map(pauli, ROWS))
GROUP = {0}
for g in STABS:
    GROUP |= {e ^ g for e in GROUP}


@cache
def reduced(e):
    return min((g ^ e for g in GROUP), key=lambda x: (weight(x), x))


def commute_sign(e, g):
    return (((e & (g >> 1)) ^ (g & (e >> 1))) & 0x15555).bit_count() & 1


@cache
def syn(e):
    return sum(mask(i) for i, g in enumerate(STABS, 1) if commute_sign(e, g))


def errors(w):
    for idx in combinations(range(9), w):
        for ps in product(range(1, 4), repeat=w):
            yield sum(p << (2 * j) for j, p in zip(idx, ps))


SINGLE = (0, *errors(1))
SMALL = {syn(e) for e in SINGLE}
LEADER = {}
for size in range(10):
    for err in errors(size):
        LEADER.setdefault(syn(err), err)
    if len(LEADER) == 64:
        break


class Gate(NamedTuple):
    tick: int
    i: int
    op: str
    a: int
    b: int = -1
    role: str = ""


class Fault(NamedTuple):
    tick: int
    op: str
    a: int
    b: int
    p: int
    q: int = 0

    def label(self):
        if self.op == "Mz":
            return f"t{self.tick} Mz v{self.a} flip"
        if self.b < 0:
            return f"t{self.tick} {self.op} v{self.a} {P[self.p]}"
        return f"t{self.tick} {self.op} v{self.a},v{self.b} {P[self.p]}{P[self.q]}"


class Obs(NamedTuple):
    s: int
    f: int
    e: int


def read_circuit(variant="reordered"):
    with (HERE / "schedule.csv").open() as file:
        rows = list(csv.DictReader(file))
    out = []
    for row in rows:
        i = int(row["check"])
        a = int(row[variant + "_first_v"])
        b = int(row[variant + "_second_v"] or -1)
        op = row[variant + "_gate"]
        role = ""
        if op == "Mz":
            # The final H selects the X-basis output, irrespective of
            # which member was the GHZ preparation root.
            decode = [g for g in out if g.i == i and g.b in ANC][-1]
            role = "s" if a == decode.a else "f"
        out.append(Gate(int(row["layer_1_based"]), i, op, a, b, role))
    return tuple(out)


A = read_circuit()
RAW = tuple(g for g in A if g.op == "Mz")


def isolate(circuit, i):
    """One 9-layer recheck, preserving every within-check operation and control."""
    block = [g for g in circuit if g.i == i]
    enc, dec = [g for g in block if g.b in ANC]
    assert enc.tick + 4 == dec.tick
    result = []
    for g in block:
        if g.op == "reset":
            t = 1 if g.a == enc.a else 2
        elif g.op == "H":
            t = 2 if g.tick < enc.tick else 8
        elif g.op == "Mz":
            t = 9 if g.role == "s" else 8
        else:
            t = g.tick - enc.tick + 3
        result.append(g._replace(tick=t))
    return tuple(sorted(result))


B = {i: isolate(A, i) for i in CHECKS}


@cache
def by_layer(circuit):
    return tuple(tuple(g for g in circuit if g.tick == t) for t in range(1, circuit[-1].tick + 1))


def check_circuit(circuit, forms=None):
    assert len(WIRES) == len(set(WIRES)) == 12 and len(EDGES) == 347
    assert len(GROUP) == 64 and all(syn(g) == 0 for g in STABS)
    assert len(SMALL) == 28 and len(LEADER) == 64
    assert sorted(circuit, key=lambda g: g.tick) == list(circuit)
    for layer in by_layer(circuit):
        used = [v for g in layer for v in (g.a, g.b) if v >= 0]
        assert len(used) == len(set(used)) and set(used) <= set(WIRES)
        for g in layer:
            assert g.a in ANC
            if g.b >= 0:
                assert tuple(sorted((g.a, g.b))) in EDGES
    owner = {}
    for g in circuit:
        if g.op == "reset":
            assert g.a not in owner
            owner[g.a] = g.i
        assert owner[g.a] == g.i and (g.b not in ANC or owner[g.b] == g.i)
        if g.op == "Mz":
            del owner[g.a]
    assert not owner
    for i in {g.i for g in circuit}:
        part = [g for g in circuit if g.i == i]
        bridge = [g for g in part if g.b in ANC]
        assert len(bridge) in (2, 4) and all(g.op == "CX" for g in bridge)
        n = len(bridge) // 2
        enc, dec = bridge[0], bridge[-1]
        members = {enc.a} | {g.b for g in bridge[:n]}
        assert len(members) == n + 1 and all(g.a == enc.a for g in bridge[:n])
        assert all(g.a == dec.a for g in bridge[n:]) and members == {dec.a} | {
            g.b for g in bridge[n:]
        }
        assert {g.a for g in part if g.op == "reset" and g.tick < enc.tick} == members
        h1, h2 = [g for g in part if g.op == "H"]
        assert h1.a == enc.a and h2.a == dec.a and h1.tick < enc.tick < dec.tick < h2.tick
        assert {(g.a, g.role) for g in part if g.op == "Mz" and g.tick > dec.tick} == (
            {(dec.a, "s"), (dec.b, "f")} | ({(bridge[n].b, "g")} if n == 2 else set())
        )
        controls = [g for g in part if g.b in DATA]
        assert all(bridge[n - 1].tick < g.tick < bridge[n].tick for g in controls)
        assert len(part) == len(controls) + 2 * (n + 1) + 2 + len(bridge)
        row = ROWS[i - 1] if forms is None else show(product_op(forms[i - 1]))
        assert sorted((g.b, g.op) for g in controls) == sorted(
            (v, "C" + p) for v, p in zip(DATA, row) if p != "I"
        )


def product_op(form):
    """A positive-sign stabilizer. Check the phase, including all Y factors."""
    e = phase = 0
    for i in CHECKS:
        if not bit(form, i):
            continue
        for a, b in zip(show(e), ROWS[i - 1]):
            if a != b and "I" not in (a, b):
                phase += 1 if a + b in ("XY", "YZ", "ZX") else -1
        e ^= STABS[i - 1]
    if phase % 4:
        raise ValueError("This gadget expects a positive-sign stabilizer")
    return e


def faults(circuit):
    """All single-location Pauli faults, including each occupied idle wire."""
    for t, layer in enumerate(by_layer(circuit), 1):
        used = set()
        for g in layer:
            used.add(g.a)
            if g.b >= 0:
                used.add(g.b)
                for pq in range(1, 16):
                    yield Fault(t, g.op, g.a, g.b, pq & 3, pq >> 2)
            elif g.op == "Mz":
                yield Fault(t, g.op, g.a, -1, 0)
            else:
                for p in range(1, 4):
                    yield Fault(t, g.op, g.a, -1, p)
        for v in WIRES:
            if v not in used:
                for p in range(1, 4):
                    yield Fault(t, "idle", v, -1, p)


def run(circuit, fault=None, incoming=0):
    """Propagate an error relative to an ideal codeword, including reset and Mz."""
    frame = {v: (incoming >> (2 * j)) & 3 for j, v in enumerate(WIRES)}
    s = f = 0
    width = max(6, max(g.i for g in circuit))
    for t, layer in enumerate(by_layer(circuit), 1):
        for g in layer:
            a, b = g.a, g.b
            x = frame[a]
            if g.op == "reset":
                frame[a] = 0
            elif g.op == "H":
                frame[a] = 2 * (x & 1) + (x >> 1)
            elif g.op == "Mz":
                y = (x & 1) ^ int(
                    fault is not None and fault.op == "Mz" and fault.tick == t and fault.a == a
                )
                out_bit = 1 << (width - g.i)
                if g.role == "s":
                    s |= y * out_bit
                elif g.role in ("f", "g"):
                    f |= y * (out_bit if g.role == "f" else out_bit >> 1)
                else:
                    raise ValueError("Measurement without role")
                frame[a] = 0
            else:
                p = P.index(g.op[1])
                r = frame[b]
                if p and r and p != r:
                    frame[a] ^= 2
                if x & 1:
                    frame[b] ^= p
        if fault and fault.tick == t and fault.op != "Mz":
            frame[fault.a] ^= fault.p
            if fault.b >= 0:
                frame[fault.b] ^= fault.q
    return Obs(s, f, pack(frame[v] for v in DATA))


@cache
def events(circuit):
    return tuple((fault, run(circuit, fault)) for fault in faults(circuit))


def compress(circuit):
    return Counter(Obs(s, f, reduced(e)) for _, (s, f, e) in events(circuit))


def raw(s, f):
    return "".join(str(bit(s if g.role == "s" else f, g.i)) for g in RAW)


def parse_raw(record):
    if not isinstance(record, str) or len(record) != 12 or set(record) - set("01"):
        raise ValueError("Expected 12 raw measurement bits")
    s = f = 0
    for y, g in zip(record, RAW):
        if g.role == "s":
            s |= int(y) * mask(g.i)
        else:
            f |= int(y) * mask(g.i)
    return s, f


if __name__ == "__main__":
    print("Raw order", " ".join(g.role.upper() + str(g.i) for g in RAW))
    for j, c in enumerate([A] + list(B.values())):
        check_circuit(c)
        E = compress(c)
        sig = {(f, syn(e)) for s, f, e in E}
        print(
            j,
            len(c),
            sum(E.values()),
            len(E),
            len(sig),
            Counter(weight(e) for s, f, e in E if not f),
        )
        if not j:
            print(
                "D0 outside W1",
                sorted(bits(s) for s in {a ^ syn(e) for a, f, e in E if not f} - SMALL),
            )
            print(
                "S5 hook",
                [
                    (fault.label(), show(o.e))
                    for fault, o in events(c)
                    if o.s == 8 and o.f == 2 and syn(o.e) == 8
                ][:4],
            )
