# EasyQECC bridge placement

The [live example](https://guluchen.github.io/EasyQECC/?example=bridge-933)
loads Trihex 36 and sets Auto PCM to k ≥ 3, d ≥ 3, n ≤ 9 and weight ≤ 5.
Press **Run**. These bounds isolate the QEC Challenge [[9,3,3]] in this
catalog. A search with wider bounds can find a higher-scoring code.

The [10-site example](https://guluchen.github.io/EasyQECC/?example=bridge-flags)
uses Fixed size with n = 5, k = 1 and shared ancillas. Press **Run**, then
**Run LER**. Set **Extra flags per check** to 0, 1 or 2 and run again. The
four checks return 0, 4 or 8 extra flag bits per round, respectively.
Bridge readouts are counted separately. A new layout can change the gates,
the number of bridges and the idle time, so LER need not decrease with φ.

## Placement contract

Choose **Place known code → Auto · best placeable PCM → Use bridge qubits**.
The default is off. The bridge option is also available for the individual
example matrices. All bridge searches run in the browser worker.

Bridge results use **Basic syndrome extraction**. The separate
[Boris FT protocol](../boris/README.md) builds interval flags for direct
CSS checks with one syndrome ancilla each.

* A check uses a connected group of one readout ancilla and zero to one or
  two extra ancillas, according to the selected cap. Every non-identity
  column has a physical coupling to at least one member. Data stay at the same
  sites for all checks.
* **Distinct ancillas** reserves the entire group and the φ extra flags per
  check. Clearing it permits different checks to share a flag after measurement
  and reset, even when they have different readout ancillas. Each check needs
  φ distinct flag neighbors of its readout, separate from every data and
  group site. Each bridge also contributes a separate measurement at φ = 0.
* A coupler in an at-most-one group competes globally with the other
  couplers in the same group. This also applies to possible follow-up checks.
* Auto merges the existing weight 4, 5 and 6 indexes up to the selected
  maximum, removes duplicates and ranks by exact k d² / n, then by ID.
  The selected CSS, n, k and d filters still apply. Only disjoint groups
  on a certified planar chip use the planar index. Contracting those groups
  preserves planarity. Reused ancillas do not give the same obstruction.
* The prefilter uses external neighbors of connected groups, the degree
  budget and pairwise overlaps. Expensive bounds can fall through to the
  solver. Small sparse cases can also be decided by complete group
  enumeration. The general encoding uses the vendored CaDiCaL WASM engine.
  Each returned assignment is checked again against the physical graph.
* A quick feasible result can be shown while higher-ranked codes are still
  being tested. **Best placeable PCM** means all higher-ranked eligible
  candidates have been ruled out. **Best PCM found** leaves at least one
  higher-ranked candidate unresolved. A timeout with no witness leaves
  feasibility unknown. The time limit covers the whole search.

For a small hardware test, paste these edges as **Custom**, enable reuse and
CSS, set k ≥ 4, d ≥ 2 and n ≤ 6, and leave weight at 6.

```text
10 20
20 30
10 11
10 12
20 21
20 22
30 31
30 32
```

The maximum degree is four. With one extra ancilla, a connected pair
can reach at most five data sites. With two extras the three centers can
reach six, so Auto can place [[6,4,2]]. Both checks can use the same three
sites, with reset between checks.

## Circuits and physical JSON

The stage shows the used sites by default. **Full chip** brings back the
whole graph. The readout site is A, extra members are B1 and B2, and
extra flags are F1, F2, etc. The selected check's couplers are bright.
A dot marks an idle ancilla. The circuit selector steps through primary
checks and, where available, individual follow-up probes.

**Export circuit JSON** uses the graph's original vertex IDs. The `data` array
is in q1…qn order. Each `routes` entry follows an original PCM row. Its
`controls` correspond to that row's non-identity columns in ascending logical
order. `primary` specifies the actual extraction circuit. Its `tick` is
one-based, with simultaneous disjoint gates sharing a tick. Each controlled
Pauli has the control first. A preparation specifies the positive eigenstate
of the listed Pauli. The zero-based `bit` fields place all syndrome bits
first, followed by the flags in check order, bridges first within each check.

Generic extraction prepares the readout in |+⟩, all other ancillas in |0⟩,
fans out with CX along a rooted tree, applies one controlled Pauli per
support site, then reverses the tree. The root is measured in X, the
partners in Z. Placement alone provides no fault-tolerance certificate.
The separate diagnostic lookup table uses an ideal follow-up syndrome in
circuit-fault mode and may report inequivalent corrections.

## Memory LER

Choose **Run LER** beside a solved placement. Basic simulates three extraction
rounds and noisy data readout for X and Z memory. The two-site [[9,3,3]]
schedule uses the primary circuit only. Its optional adaptive measurements
are excluded. Expand **Memory LER** to change error rates or shots first.
The primary profile has 42 H gates and 153 two-qubit gates per three-round
shot. Their default probabilities are 0.00001 and 0.001 per gate. Idle,
reset and readout each have their own probability, initially 0.001.

Read `readouts_per_round` in the circuit JSON and in the Basic report.
`flags_per_check` gives the actual extra flag count per check. `flag_bits`
and `bridge_bits` index the auxiliary part of the readout in every round.
`flag_sites` and `bridge_sites` count distinct sites in each role. A qubit
can return a bridge bit in one check and a syndrome in another.
The [protocol guide](../boris/README.md) describes decoding and replay.

## Verified [[9,3,3]] program

The adaptive controller requires the exact [catalog PCM](../../EasyQECC/pcm/matrices/9-3-3.pcm),
reuse enabled, φ = 0 and a simultaneous embedding of all required edges.
The PCM is non-CSS. The worker searches for this embedding using logical
wire slots on the actual graph, including edits. The physical labels in
`witness.json` and `schedule.csv` are reference labels used by the builder.
If a general placement succeeds without the complete program, the adaptive
panel stays hidden and the exported `adaptive` field is null.

The primary circuit uses nine data sites and a pool of three resettable
ancillas. Each primary measurement uses two of the three. The seven
syndromes and seven flags are listed in order S5, S1, S2·S4, S6, S3·S5,
S2, S3. Products are measured physically. Each raw flag arrives before its
syndrome. The controller requests actual follow-up measurements and uses
no ideal syndrome. The physical primary sequence is 93 operations in
51 layers with 51 two-qubit gates.

| Extra ancillas allowed per check | Verified cases | Reachable complete records | Maximum probes |
| --- | ---: | ---: | ---: |
| 1 | 154,772 | 1,994 | 6 |
| 2 | 154,486 | 1,971 | 4 |

The two-extra version can request S2·S5 with a syndrome and two ordered
flags. Each probe starts a fresh local clock. A prior frame remains active
throughout the round. Normalize each syndrome by XOR with the commutation
bit of that frame and the measured Pauli. Keep flags unchanged. Index
`policy.roots` by interleaved normalized flag/syndrome pairs, then index the
requested probe's branches by the binary word syndrome followed by flags.
A leaf is a frame increment, multiplied into the prior frame modulo phase.
The UI holds the frame on an inconsistent or `outside` history.

Try syndrome `0000101` and flags `1000000` with the identity frame. The update
is Y3 Y4. With the same syndrome and all flags clear, the two-extra policy
requests S6, S5 and S2·S4 along the all-zero reply path, then returns X9.

Logical recovery is verified for one input Pauli error with no circuit
fault, or a clean input and at most one circuit fault. A clean input with a
fault can leave a correctable single-qubit residual. For other input
syndrome sectors the verifier also checks the distance to some code state.
That check makes no claim about the original logical information. The model
covers reset, H, controlled Pauli, readout flips and idle wires in the
scheduled layers. It excludes multiple faults, leakage, crosstalk, extra
classical latency and decompositions into device-specific native pulses.
The site simulates placement and interprets supplied readouts. It does
not submit hardware jobs.

## Rebuild and test

From the Pages repository root, run Python 3.10+ with assertions enabled
and Node 22.16+.

```sh
python3 -B scripts/bridge933/build.py
node scripts/test-easyqecc-bridge.mjs
```

The builder uses the standard library. The optional independent tableau
test requires Stim (tested with 1.16.0).

```sh
python3 -B scripts/bridge933/stim_check.py
```

Serve the repository locally with `python3 -m http.server --bind 127.0.0.1 8000`.
With Playwright and its browsers available, run in another terminal

```sh
node scripts/test-easyqecc-bridge-browser.cjs
BROWSER=webkit node scripts/test-easyqecc-bridge-browser.cjs
node scripts/test-easyqecc-bridge-ler-browser.cjs
BROWSER=webkit node scripts/test-easyqecc-bridge-ler-browser.cjs
```

The browser tests exercise the real worker, the low-degree examples,
noncontiguous IDs, AMO groups, both decoder caps, export, session restore
and cancellation. The Node tests compare against an independent
brute-force oracle, validate catalog metadata and traverse every policy
branch with and without a prior Pauli frame.

The catalog matrices retain the [QEC Challenge attribution and license](../../EasyQECC/pcm/).
The small manual-example bundle mirrors the Pauli rows in
[EasyQECC examples/matrices](https://github.com/guluchen/EasyQECC/tree/f6ea6b30bfab02cd3a5cfd613b477e46e2b68c94/examples/matrices).
