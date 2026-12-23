# Basic syndrome extraction and Boris FT for EasyQECC

[Compare three-round memory LER](https://guluchen.github.io/EasyQECC/?example=ler)
on a [[9,1,3]] surface code. The default 5 × 5 grid with diagonals can host two
interval flags. [Try the same code on a plain 5 × 5 grid](https://guluchen.github.io/EasyQECC/?example=ler&case=grid-5x5-place-surface-9-1-3)
to see automatic CNOT reordering when there are no free flag sites.

[Open the interactive example](https://guluchen.github.io/EasyQECC/?example=boris) to inspect the
[[9,1,3]] surface code on a 5 × 5 grid with diagonal edges. **Basic syndrome extraction**
is the default for a new placement. For a direct CSS placement, choose **Boris FT protocol**
under **Extraction protocol**. In **Memory LER**, choose **Joint Multi-Round
Scheduling** for the three-round search. Routed CSS trees can also run Boris
in the scheduled memory comparison.

[Try shared flags](https://guluchen.github.io/EasyQECC/?example=shared) to
place Steane checks using seven data sites, three readouts and one flag.
[Try bridge synthesis](https://guluchen.github.io/EasyQECC/?example=bridge-search)
to generate a code on an eight-site chain of hubs.

The example starts with two Z flags. Select **Open decoder** to try a readout, inspect the
lookup table, sample a memory experiment or download a Stim circuit. To see how the order
changes the hardware cost, open **CNOT order**. Replace the first and fourth Z rows with
`[0,3,1,4]` and `[4,7,5,8]`, leaving every other row intact. **Build order** verifies this
order with zero flags and reduces the mapped qubit count from 19 to 17.

## Run locally

This Rust implementation of Boris's Python `flag-lookup` protocol powers both the CLI
and the browser worker. It runs on a current stable Rust toolchain without Python, a SAT
solver or a remote service. In the standalone source directory, try

```sh
cargo test --locked
cargo run --release --locked -- steane.json > report.json
```

[steane.json](steane.json) supplies identical X and Z check matrices of the [[7,1,3]]
Steane code. Each sector needs three interval flags for ascending data order.
The example readout applies X to data column 0 at round 2. The memory experiment
also writes 10,000 sample outcomes as counts and a Stim circuit into the report.

Use **Export JSON** in the browser and pass the downloaded file directly to the CLI
to recompute a placement. Only its `request` is used. Edit that object or extract it
to a new input file to change the settings. A fresh CLI report contains the results.
Keep the input for future runs.

```sh
cargo run --release --locked -- easyqecc-boris.json > repeated.json
jq -r .memory.stim report.json > steane.stim
```

## Inputs

Use one of these representations.

* **Matrix** — `h_x` and `h_z` each contain nonempty rows of binary numbers in data-column
  order. The optional `n` must match the common width. Both sectors must have distance
  3 or 4 and at least one logical qubit must remain. The engine checks commutation, rank
  and both distances. It accepts dependent checks.
* **Placement** — `layout` is an EasyQECC layout or a successful case containing one. Fixed Boris needs direct checks. Scheduled Boris also accepts CSS bridge trees.
  Supply `graph.vertices` in placement order and `graph.edges` as pairs of hardware IDs.
  Optional `graph.amo_groups` lists groups of mutually exclusive couplers, each represented
  by a list of ID pairs. The layout uses vertex **indices** for `data_of_qubit`,
  `ancilla_of_stab` and `flags_of_stab`. Its `data` mask and `m` rows of `h_x` and `h_z`
  span the hardware vertices. Each row acts in exactly one basis. See the
  [noncontiguous ID test](tests/protocol.rs) for a complete example.
  Set `layout.distinct_ancilla` or the case's `params.distinct_ancilla` to
  `false` to allow serial reuse across checks. With `true` the check ancillas
  and flags are globally distinct. Older requests that omit this policy keep
  exclusive flags and require distinct ancillas within each sector.

The implementation stores at most 128 data qubits, 128 checks per basis and 128 flags
per basis. Exact searches and enumeration of fault pairs are intended for small codes.
All JSON indices start at zero. The web interface numbers visible qubit and check labels
from one.

| Optional field | Meaning |
| --- | --- |
| `orders` | Object with `X` and `Z` arrays. Each row permutes one check's data columns. Ascending is the default. Padding with −1 is allowed. |
| `flags` | Object with `X` and `Z` arrays of `[check, open, close]`. Supply both to verify fixed intervals, or omit to minimize each sector. Empty arrays test a bare circuit. |
| `table` | `all` by default. `dangerous` omits flagged events equivalent to zero or one data fault. |
| `unflagged` | `extended` by default, or `plain` for the data-only minimum-weight model. |
| `miss` | `auto` chooses minimum weight (`mw`) at distance 3 and detection (`detect`) at distance 4. |
| `backprop` | Defaults to true. Includes backpropagation and flag-close fault sources. |
| `readouts` | List of independent raw measurement histories, as in the example. |
| `memory` | Stim export and optional sampling, described below. |

For a check of weight `w`, interval endpoints are distinct odd positions from 3 to
`2w − 1` in ascending order. A single hook raises a flag strictly inside that interval.
Check numbers are local to the sector. The report also lists the original PCM rows.

## Reading a result

1. `sectors.X` and `sectors.Z` report the code distance `d_code`, the distance with hook
   errors `d_ext` and the flagged distance `d_fext`. For a fixed order, the search enumerates
   short logical failures and minimizes the number of intervals satisfying all coverage
   requirements. It uses exact branch and bound. Other optima can exist.
2. `verified` requires the target flagged distances, an independent check over location
   columns, conflict-free lookup tables and successful correction of every modeled single
   fault. At distance 4, every pair must also be corrected or detected. Pair counts at
   distance 3 are diagnostics. The event model covers data, hook locations, flag readout,
   backpropagation, flag closure and gate slots. These checks apply to that sector model.
3. `mapping` is null for a matrix. A placement returns `mapping.ok` and either a reason or
   a physical wire map. The mapper starts with the reserved flags and then
   assigns adjacent idle sites under the hardware coupler exclusions. Data
   and direct readout locations stay fixed.
4. `circuit` schedules X then Z. Each layer contains `[control, target, sector_check]`.
   Circuit wires are data, X ancillas, Z ancillas, X flags and Z flags, in that order.
   If checks reuse the same physical ancilla or flag within a sector, `batches`
   lists original check and flag indices and the layer range `[start,end)`.
   Each batch measures its own results before the next reset. The decoder
   restores the original check and interval order.
5. `mapping.wires` maps circuit wires to placement indices. `physical_ids` gives
   the corresponding hardware labels. `stim_wires` maps virtual wires onto
   compact Stim indices, and `stim_vertices` maps Stim indices back to the
   placement. A reused vertex occupies one Stim qubit even across X and Z
   blocks. A circuit without a physical mapping is an abstract experiment.

## When flags do not fit

The placement setting φ reserves adjacent flags for each check. Basic uses all
reservations. Boris uses the ones it needs and can assign additional neighbors.
Intervals of the same check require different sites. Under `distinct_ancilla:
false`, different checks can use the same site even when their readout ancillas
differ. No flag can also be a data or readout site. Coupler exclusions hold
across all batches.

If the requested order fits, the builder keeps it. If automatic interval synthesis or
flag placement fails but the unflagged schedule fits, the builder maximizes **bare**
`d_ext` for X and Z independently, keeping the PCM and physical placement. For each
target from `d_code` downwards it searches CNOT permutations and prunes a prefix as
soon as its syndrome and logical signature imply a shorter failure. A prefix is
equivalent to its complementary suffix modulo the measured stabilizer. Reversal and
swapping either endpoint pair preserve the bare distance. For distances three and
four it suffices to test up to two and three fault columns, respectively.

For the selected maximum-distance orders the builder jointly assigns X and Z
intervals, prioritizing the smaller `d_fext`, then their sum, then fewer flags.
An equally good bare order may have a different flagged distance or layer count.
The search does not optimize LER. The report records `fallback.requested_orders`,
`original_d_ext`, `max_d_ext` and the original failure reason. `orders` and `flags`
always describe the circuit actually returned. An explicit `flags` list pins the
intervals for diagnosis. Shared sites are handled by the physical schedule.

A recovered schedule can have `mapping.ok = true` and `verified = false`. The
comparison marks that circuit with † and gives its measured LER without claiming
the original fault-tolerance target. No physically impossible circuit is included.

## Compare Basic and Boris memory

After solving, select **Run LER** next to the placement. To change the physical
error probabilities or shots per basis first, open **Memory LER** in the circuit
panel. If you change the graph or φ, run the solver to apply those settings.
**Last run LER** always refers to the last solved placement.

Each row measures a full memory experiment in X or Z. Every shot includes data preparation, three complete extraction rounds,
and noisy data measurement in the preparation basis. The decoder makes the final
correction from the parity of these data outcomes. The LER counts shots with any
logical failure divided by all shots. Counts and 95% Wilson intervals are available
per basis. Stopping a comparison keeps completed rows available for export.
A detected rejection is reported separately. The LER is per three-round
experiment. It should not be interpreted as a per-round or per-logical-qubit rate.

### Error probabilities

Set these probabilities before pressing **Run LER**. Both protocols use the
same settings. The table under **Counts, 95% intervals & Stim files** counts
the actual operations per shot across all three rounds and the data boundaries.

| Field | `memory.noise` key | Default | Physical event |
| --- | --- | ---: | --- |
| 1Q gate | `single_qubit` | 0.00001 | One `DEPOLARIZE1` after an explicit one-qubit gate (currently H) |
| 2Q gate | `two_qubit` | 0.001 | One `DEPOLARIZE2` per CX, CY or CZ pair, including bridge and flag interactions |
| Idle / layer | `idle` | 0.001 | One `DEPOLARIZE1` per live idle qubit per layer |
| Reset | `reset` | 0.001 | Basis flip after preparation of data or an auxiliary qubit |
| Readout | `measurement` | 0.001 | Basis flip before each measurement, including the last data readout |

Rates are probabilities in [0, 1]. The single-qubit depolarizing channel
shares its probability equally across X, Y and Z. The two-qubit channel
shares it across the 15 nonidentity Pauli pairs. Basis preparation and
measurement (R, RX, M, MX) use their own flip rates. The current Boris schedule
uses CX and native basis operations, so its 1Q gate count is zero. Changing
the 1Q rate affects only circuits with explicit one-qubit gates, such as the
[scheduled bridge example](https://guluchen.github.io/EasyQECC/?example=bridge-933).

Put the rates in the `memory` object of either protocol. For example, this
request uses the defaults except for a lower idle rate.

```json
{
  "basis": "Z",
  "rounds": 3,
  "noise": { "single_qubit": 0.00001, "two_qubit": 0.001, "idle": 0.0002 },
  "sample": { "shots": 10000, "seed": 0, "final": "decode" }
}
```

The result includes all effective rates in `memory.noise` and counts in
`memory.noise_locations`. Locations with rate zero still count. Setting
`memory.idle` to `false` disables idle locations altogether.
Choose **Uniform p** or supply only `memory.p` for one probability on all
enabled locations and the legacy report format. Per-operation entries override
`p` when both are present. With `"p": 0, "noise": {"two_qubit": 0.001}` only
two-qubit gates contribute errors. The experiment reports a single LER per
protocol and basis. LERs from isolated noise channels generally do not add up
to the LER of the combined model.

### Schedules and decoding

Basic uses the actual gate stream in PCM order, retaining flags, wire reuse and
explicit ticks. For an adaptive bridge profile it repeats the primary circuit only.
Boris uses its X and Z blocks, physical batches and currently applied orders. The two
schedules can have different idle exposure, flag overhead and decoding rules.

For CSS checks the two protocols wait for two equal syndrome readings and then
use the data readout for the final decision. Basic propagates single Pauli faults
through its gates to build a lookup keyed by relevant flags and opposite-check
syndrome. Ambiguous entries prefer smaller data weight, then earlier columns.
`decoder.ambiguous_keys` counts keys with inequivalent corrections. Lookups use
the extended minimum-weight fallback and distance-four detection rule. Flag
timing follows acquisition order. A flag inside a split syndrome resets agreement.

For mixed Pauli checks, the initial product state may give random check results.
Basic uses deterministic first-round products, later syndrome differences, measured
flags, and the final data parities. A single-fault history table votes on the logical
flip using the probability of each local Pauli. Unseen histories fall back to a
minimum-data-weight correction of the final parity. The X and Z memory experiments
can probe different logical observables. This decoder has no FT guarantee.

**Download experiment JSON** saves the exact requests and reports. Recompute all
rows or extract one input using the public CLI.

```sh
cargo run --release --locked -- easyqecc-memory.json > repeated.json
jq '.runs[0].request' easyqecc-memory.json > basic.json
cargo run --release --locked -- basic.json > basic-report.json
jq -r .memory.stim basic-report.json > basic.stim
```

The Basic request takes `protocol` equal to `"basic-syndrome-extraction"`, `circuit`
from the EasyQECC inspector and `memory` with `basis`, `rounds: 3`, optional
`noise` or `p`, optional `idle` and optional `sample`. Set `sample.shots` and optionally `seed` (default 0).
The comparison uses `agree: 2`, `final: "decode"` and idle noise. Basic supports up
to 128 data qubits and 128 checks. The number of auxiliary measurements can
exceed 128. `wires` maps Stim indices to placement vertices.
`memory.check_det` contains the first-round observable products
and subsequent check differences. `flag_det` and `final_det` index the flag and
boundary detectors. `syn_det` selects the basis-specific CSS syndrome detectors.

Basic reports `readouts_per_round.flags_per_check` for the extra flags (F).
`flag_sites` counts the unique physical flag positions. A shared site is
measured once per check that uses it and reset before reuse. `bridge_sites`
counts unique bridge positions (B), including those that perform syndrome
readout for a different check. The qubit total includes each physical site once.
`flag_bits` and `bridge_bits` partition the zero-based indices into each
`memory.flag_det` row. For example, on a [[9,3,3]] primary profile with
φ = 0, three physical sites supply seven bridge bits and zero extra flag
bits. Reserving extra flags selects the general placement path and can
change routing, gate count and idle time.

## Joint Multi-Round Scheduling

Add `"scheduling":"joint"` to a Basic or Boris `memory` object with
`"rounds":3` and final data decoding. Use `"repeat"` for the same search
and decoder restricted to repeating one round. By default both modes keep
the placement and Boris interval order unchanged. They consider both bases for
every schedule even if the request asks to sample only one. The search is
bounded. It prioritizes single-fault safety, then the leading pair error
weight of the worse basis. A periodic circuit wins a tie.

Use `scheduling.rounds` for the timed physical gates, `memory.stim` for
the sampled circuit and `memory.sample` for the measured three-round LER.
`scheduling.single_fault_ok` covers physical memory readout in X and Z.
The original Boris verification is retained as `interval_verified`.
The detector-history decoder uses the actual acquisition order of each
round. Its predictions beyond two faults are approximate. See
`decoder.audit.pair_truncated` for limits on large tables. To decode an
external detector sample, set `memory.predict` to one array of fired
zero-based detector IDs per shot and read `memory.predictions`. Omit
`memory.sample` to skip simulation.

### Optional bridge and flag allocation

For a scheduled physical experiment, include `graph` and `layout` in the
request, plus `"allocation":{}` in `memory`. Basic takes this physical input
in place of `circuit`. Per-check limits are `max_bridges` (0–2 extra tree
members) and `max_flags` (0–128 extra flags). Use `max_bridge_sites`,
`max_flag_sites` and `max_qubits` to cap distinct physical sites. A reused
site can produce multiple readout bits. `limit` bounds the number of rated
allocations per position from 1 to 32, with a default of 4. These settings apply to
one protocol at a time. The same selected layout is used for X and Z.

By default the allocator keeps data and syndrome sites fixed. It verifies
all required edges and enforces the sharing policy. It tries different
bridge trees, data controllers and flag sites before sampling. Boris retains
explicit orders and intervals. With automatic intervals it can choose a
`d_ext` fallback when flags are scarce. Inspect `report.allocation` for the
chosen layout and scores. Check `interval_verified` and
`scheduling.single_fault_ok` separately. The search is bounded and cannot
guarantee the lowest LER. Adaptive bridge profiles keep fixed resources.

### Optional data and syndrome placement

Add `"placement":"auto"` inside `memory.allocation` to search for new
physical sites for the same ordered PCM. The original position competes
whenever it meets the budgets. `placement_limit` (1–8, default 2) counts
additional positions. The default budget rates up to 12 allocations in
total per protocol. Use `"placement":"fixed"` without `placement_limit`
to keep the original sites during resource allocation.

Inspect `report.allocation.placement` for the zero-based selected position,
per-position comparisons and `data_moves` and `ancilla_moves`. Move indices
start at zero and endpoints use hardware IDs. The winner's complete
`report.allocation.layout` and `active_couplers` use graph indices.
This bounded search leaves the input placement unchanged. All three
rounds use the same assignment, with no extra runtime swaps.

## Boris readouts and configurable memory experiments

For each `readouts` entry choose `sector` as the **error** component. X errors use
Z syndromes and X flags. Z errors use X syndromes and Z flags. In each round supply raw
`syndrome` and `flags` bit strings in the displayed order, with the first bit on the left.
Use an empty flag string when the sector has no flags. The decoder tracks a Pauli frame
and waits for `agree` matching syndromes (default 2). It processes X flags before that
round's syndrome and Z flags afterwards. A trace step numbered 0 is the final decision.
Supply `final_syndrome` for the final decode mode, or omit it for check mode. Optional
`data_error` enables classification of the remaining error.

`memory` takes `basis` (`X` or `Z`), `rounds`, optional `noise` or `p`, and optional
`idle` (default true).
A Z memory tests the X decoder and vice versa. The circuit models reset and readout
flips, two-qubit depolarization and optional idle depolarization. `memory.sample` takes
`shots`, optional `seed` (0), `agree` (2), `final` (`decode` by default), `max_failures`
(stop at that many logical errors) and `trace` (number of nonpassing examples to retain).
The sampler follows the relevant CSS component of the same gates used for Stim export.

**Data readout** (`"final": "decode"`) uses the syndrome of the final data measurement
for the last correction. This closes the memory experiment without adding a check round.
It resolves late errors for the distance-three decoder. A decoder that declines a
correction can still report a rejected shot. For a comparison using only the noisy
check history, choose **Noisy checks** (`"final": "check"`). A nonzero residual
syndrome then counts as undecided. Both settings use the same Stim circuit.

The logical error rate is the number of logical errors divided by all sampled shots.
The JSON report always includes pass, logical, undecided and rejected counts. Manual
readout histories still require `final_syndrome` to use the last data measurement.

The exact search can select different minimum flag sets from Python SAT. For equal-cost
minimum-weight corrections the Rust decoder uses input-column order. This can change the
frame and distance-three pair counts. To compare tables, give both implementations the
same order and flags.

## Rebuild the public web module

In the public site checkout, run these commands from `scripts/boris`. Use the
`wasm-bindgen-cli` version matching `Cargo.lock`.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.129 --locked
bash build-web.sh
node ../test-easyqecc-boris.mjs
node ../test-easyqecc-ler.mjs
```

The worker loads `boris.js` and `boris_bg.wasm` under `EasyQECC/pkg/boris`. For an
end-to-end check with Playwright installed, serve the site root over HTTP and run
`node scripts/test-easyqecc-boris-browser.cjs http://127.0.0.1:8000/EasyQECC/`
and `node scripts/test-easyqecc-ler-browser.cjs http://127.0.0.1:8000/EasyQECC/`
from the site root. Set `BROWSER=webkit` for the mobile viewport.

The original `flag-lookup` project credits A. Strikis, D. E. Browne and M. E. Beverland,
[High-performance syndrome extraction circuits for quantum codes](https://arxiv.org/abs/2603.05481),
for the residual-error and extended-code definitions.
