"""Independent stabilizer-tableau check of every elementary physical event.

Optional dependency: stim (tested on 1.16.0). Three noiseless reference
qubits exist only in this verification, never in the physical schedule.
"""

import json
from functools import cache

import stim

from circuits import FIRST, FORMS, TESTS, encode, name, parity
from model import (
    LEADER,
    ROWS,
    WIRES,
    P,
    by_layer,
    events,
    show,
    syn,
)

if not __debug__:
    raise RuntimeError("Use Python without -O")

# Data 0..8. Reference 9..11. Hardware ancillas 12..14.
Q = {v: (i if i < 9 else i + 3) for i, v in enumerate(WIRES)}
base = stim.Tableau.from_stabilizers(
    [stim.PauliString(s) for s in ROWS], allow_underconstrained=True
)
check = [stim.PauliString(s + "III") for s in ROWS]
for j in range(3):
    for axis, logical in (("X", base.x_output(6 + j)), ("Z", base.z_output(6 + j))):
        ref = "I" * j + axis + "I" * (2 - j)
        check.append(logical + stim.PauliString(ref))
prep = stim.Tableau.from_stabilizers(check).inverse()


@cache
def operators(circuit):
    seq = []
    for layer in by_layer(circuit):
        before = stim.Circuit()
        meas = []
        for g in layer:
            if g.op == "Mz":
                meas.append(g)
            else:
                before.append(
                    "R" if g.op == "reset" else g.op, [Q[g.a]] + ([Q[g.b]] if g.b >= 0 else [])
                )
        seq.append((before, meas))
    return tuple(seq)


@cache
def sign_vector(e):
    err = stim.PauliString(show(e) + "III")
    return tuple(1 if err.commutes(g) else -1 for g in check)


def physical(circuit, fault=None, incoming=0):
    sim = stim.TableauSimulator()
    sim.set_inverse_tableau(prep)
    sim.set_num_qubits(15)
    if incoming:
        sim.do(stim.PauliString(show(incoming)))
    read = []
    for tick, (gates, meas) in enumerate(operators(circuit), 1):
        sim.do(gates)
        for g in meas:
            z = sim.peek_z(Q[g.a])
            assert z in (-1, 1), ("random readout", g, fault)
            v = int(sim.measure(Q[g.a]))
            assert v == (z == -1)
            if fault and fault.tick == tick and fault.op == "Mz" and fault.a == g.a:
                v ^= 1
            read.append((g, v))
        if fault and fault.tick == tick and fault.op != "Mz":
            for wire, p in ((fault.a, fault.p), (fault.b, fault.q)):
                if p:
                    getattr(sim, P[p].lower())(Q[wire])
    state = tuple(sim.peek_observable_expectation(g) for g in check)
    return read, state


def compare(circuit, mode, k, fault, incoming, expected):
    s, f, e = expected
    if mode:
        n = len(FORMS[mode])
        s = (s ^ encode(mode, syn(incoming))) << (7 - n)
        f <<= 7 - n
    else:
        s = (s ^ (parity(k, syn(incoming)) << 5)) << 1
        f <<= 1
    reads, signs = physical(circuit, fault, incoming)
    for g, y in reads:
        digit = ((s if g.role == "s" else f) >> (7 - g.i - (g.role == "g"))) & 1
        assert y == digit, (mode, k, fault, incoming, g, y, digit)
    assert signs == sign_vector(e ^ incoming), (mode, k, fault, incoming, show(e), signs)


def main():
    counts = {}
    for mode, k, circuit in [(m, None, c) for m, c in FIRST.items()] + [
        (None, k, c) for k, c in TESTS.items()
    ]:
        label = mode if mode else name(k)
        count = 0
        for e in LEADER.values():
            compare(circuit, mode, k, None, e, (0, 0, 0))
            count += 1
        for j, (fault, obs) in enumerate(events(circuit)):
            compare(circuit, mode, k, fault, 0, obs)
            # Cycle through all 64 sectors to test superposition of a
            # nontrivial syndrome with a real internal fault.
            compare(circuit, mode, k, fault, LEADER[(17 * j + 5) % 64], obs)
            count += 2
        counts[label] = count
    print(
        json.dumps(
            {
                "stim": stim.__version__,
                "cases": counts,
                "total": sum(counts.values()),
                "checked_observables": len(check),
                "failures": 0,
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
