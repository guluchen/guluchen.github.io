"""The new seven measurements, the original six, and all physical probes."""

from functools import cache

from model import (
    ANC,
    CHECKS,
    DATA,
    GROUP,
    LEADER,
    SMALL,
    A,
    B,
    Gate,
    Obs,
    bit,
    check_circuit,
    compress,
    events,
    mask,
    product_op,
    reduced,
    run,
    show,
    syn,
    weight,
)


def parity(form, s):
    return (form & s).bit_count() & 1


def name(form):
    return "·".join("S" + str(i) for i in CHECKS if bit(form, i))


BASE = tuple(map(mask, CHECKS))
S16, S24, S35, S25 = (mask(i) | mask(j) for i, j in ((1, 6), (2, 4), (3, 5), (2, 5)))
FORMS = {
    "seven": (mask(5), mask(1), S24, mask(6), S35, mask(2), mask(3)),
    "legacy": BASE,
}
# Each list is in time order, q numbers are 1-based. No extra physical wire.
LANES = {
    S24: {47: (3, 4, 8), 48: (6, 2, 7)},
    S35: {47: (3, 9, 4), 111: (1, 5, 8)},
    S16: {48: (2, 6, 9), 111: (1, 7, 5)},
    S25: {47: (4, 8), 48: (6, 9), 111: (1, 5)},
}
PAIRS = {mask(i): frozenset(g.a for g in c) for i, c in B.items()}
PAIRS.update({k: frozenset(v) for k, v in LANES.items()})
PROBES = (*BASE, S24, S35, S16, S25)
BY_NAME = {name(k): k for k in PROBES}


def two_controls(form):
    if form in BASE:
        return [(g.tick, g.a, g.b, g.op) for g in B[BASE.index(form) + 1] if g.b in DATA]
    row = show(product_op(form))
    return [
        (t, a, DATA[q - 1], "C" + row[q - 1])
        for a, line in LANES[form].items()
        for t, q in enumerate(line, 4)
    ]


def pipeline(forms):
    """Period seven. Nonshared ancilla is free early enough for the next H.
    At a boundary, measure the shared flag before resetting it as a partner.
    """
    out = []
    for j, x in enumerate(forms):
        i = j + 1
        pair = PAIRS[x]
        assert len(pair) == 2
        seed = next(iter(pair - PAIRS[forms[j - 1]])) if j else min(pair)
        (partner,) = pair - {seed}
        root = next(iter(pair - PAIRS[forms[j + 1]])) if i < len(forms) else max(pair)
        (flag,) = pair - {root}
        sub = [
            Gate(1, i, "reset", seed),
            Gate(2, i, "H", seed),
            Gate(2, i, "reset", partner),
            Gate(3, i, "CX", seed, partner),
        ]
        sub += [Gate(t, i, op, a, b) for t, a, b, op in two_controls(x)]
        sub += [
            Gate(7, i, "CX", root, flag),
            Gate(8, i, "Mz", flag, -1, "f"),
            Gate(8, i, "H", root),
            Gate(9, i, "Mz", root, -1, "s"),
        ]
        out.extend(g._replace(tick=g.tick + 7 * j) for g in sub)
    return tuple(sorted(out))


def three_members():
    # S2*S5, one syndrome on v47 and two independent flag measurements.
    r, b, c = ANC
    g = [Gate(1, 1, "reset", a) for a in ANC]
    g += [Gate(2, 1, "H", r), Gate(3, 1, "CX", r, b), Gate(4, 1, "CX", r, c)]
    row = show(product_op(S25))
    for a, line in LANES[S25].items():
        g += [Gate(t, 1, "C" + row[q - 1], a, DATA[q - 1]) for t, q in enumerate(line, 5)]
    g += [
        Gate(7, 1, "CX", r, c),
        Gate(8, 1, "CX", r, b),
        Gate(9, 1, "H", r),
        Gate(9, 1, "Mz", b, -1, "f"),
        Gate(9, 1, "Mz", c, -1, "g"),
        Gate(10, 1, "Mz", r, -1, "s"),
    ]
    return tuple(sorted(g))


FIRST = {"seven": pipeline(FORMS["seven"]), "legacy": A}
TESTS = {mask(i): tuple(g._replace(i=1) for g in c) for i, c in B.items()}
TESTS.update({k: pipeline([k]) for k in (S24, S35, S16)})
TESTS[S25] = three_members()


def flag_n(k):
    return len(PAIRS[k]) - 1


def count2(c):
    return sum(g.b >= 0 for g in c)


def encode(mode, t):
    return sum(parity(k, t) << j for j, k in enumerate(reversed(FORMS[mode])))


INVERSE = {m: {encode(m, t): t for t in range(64)} for m in FORMS}


def obs_order(mode):
    return [g for g in FIRST[mode] if g.op == "Mz"]


def string(mode, u):
    return format(u, "0" + str(len(FORMS[mode])) + "b")


def parse_bits(s, n):
    if not isinstance(s, str) or len(s) != n or set(s) - set("01"):
        raise ValueError(f"Expected {n} binary digits")
    return int(s, 2)


def raw_bits(mode, s, f):
    return "".join(string(mode, s if g.role == "s" else f)[g.i - 1] for g in obs_order(mode))


def unroll(mode, record):
    n = len(FORMS[mode])
    parse_bits(record, 2 * n)
    s = f = 0
    for g, y in zip(obs_order(mode), record):
        v = int(y) << (n - g.i)
        if g.role == "s":
            s |= v
        else:
            f |= v
    return s, f


def test_obs(k, obs):
    s, f, e = obs
    return Obs(s >> 5, f >> (6 - flag_n(k)), e)


@cache
def test_events(k):
    return tuple((fault, test_obs(k, o)) for fault, o in events(TESTS[k]))


def check_all():
    assert len(GROUP) == 64
    for mode, c in FIRST.items():
        forms = FORMS[mode]
        check_circuit(c, forms)
        assert len(INVERSE[mode]) == 64 and len(obs_order(mode)) == 2 * len(forms)
        assert all(run(c, incoming=e) == Obs(encode(mode, t), 0, e) for t, e in LEADER.items())
        M = {}
        for s, f, e in compress(c):
            assert f.bit_count() <= 1 and (f or weight(e) <= 1)
            assert M.setdefault((f, syn(e)), e) == e
        if mode == "seven":
            assert all(
                syn(e) ^ INVERSE[mode][s] in SMALL
                for s, f, e in compress(c)
                if not f and s in INVERSE[mode]
            )
    for k, c in TESTS.items():
        check_circuit(c, [k])
        assert all(
            test_obs(k, run(c, incoming=e)) == Obs(parity(k, t), 0, e) for t, e in LEADER.items()
        )
        M = {}
        for fault, (s, f, e) in test_events(k):
            assert f or weight(reduced(e)) <= 1
            assert M.setdefault((f, syn(e)), reduced(e)) == reduced(e)


if __name__ == "__main__":
    check_all()
    for m, c in FIRST.items():
        print(m, list(map(name, FORMS[m])), c[-1].tick, count2(c), len(events(c)))
        print("read order", [(g.tick, g.a, g.role, g.i) for g in obs_order(m)])
    for k, c in TESTS.items():
        print(name(k), show(product_op(k)), c[-1].tick, count2(c), len(events(c)))
