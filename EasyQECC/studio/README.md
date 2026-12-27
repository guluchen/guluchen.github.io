# EasyQECC Studio

[Open the workspace](https://guluchen.github.io/EasyQECC/studio/) · [Try verified encoding with Boris](https://guluchen.github.io/EasyQECC/studio/?demo=boris) · [Run the Bridge demo](https://guluchen.github.io/EasyQECC/studio/?demo=bridge)

Studio searches for a parity-check matrix (PCM) and a placement on a connectivity graph. The four steps are **PCM & placement → Encoding → Syndrome extraction → Analysis**. Prepare a known logical input, schedule the measurements and compare decoders on the same circuit. The browser and the terminal runner use the same WebAssembly solver. Your graph and results stay on your machine.

## Try all four methods on the 5 × 5 grid

**Max shared ancilla** defaults to **0** for every method, including Place PCM. Each physical ancilla or flag can serve one check. Enter **1** for up to two checks per site, **2** for three, and so on. The same cap applies to syndrome roots, all bridge sites, both Tangled readouts and flags. Each check counts once, even when it is measured repeatedly. Data sites remain separate. Flags cannot double as measurement sites.

The solver keeps the limit at every size, even after a timeout. Results show the number of shared sites and the largest number of checks on one site. Once a placement is selected, changing circuit options does not move these sites.

Select a method and press **Synthesize PCM**. For the shared examples in the table, first choose **5 × 5 example** below the sharing field. This sets the displayed limit for the example. Without that step, non-Direct searches can take much longer or run out of space. Each link opens the same form with that method selected. The solver chooses the rows, sites and routes from scratch. It starts at the size shown and tries larger sizes when needed.

| Method | Minimum n | CSS checks only | Example sharing limit | Maximum bridges per check | Maximum weight |
| --- | ---: | --- | --- | ---: | ---: |
| [Direct](https://guluchen.github.io/EasyQECC/studio/?method=direct) | 9 | Yes | 0 | 0 | n |
| [Bridge](https://guluchen.github.io/EasyQECC/studio/?method=bridge) | 6 | No | 4 | 1 | n |
| [Tangled](https://guluchen.github.io/EasyQECC/studio/?method=tangled) | 5 | No | 3 | 0 | n |
| [Mixed](https://guluchen.github.io/EasyQECC/studio/?method=mixed) | 7 | No | 5 | 4 | 4 |

Each search uses k ≥ 1, d ≥ 3, zero flags, 30 seconds and at most 1,000 SAT models per size. It stops at the first accepted solution. The presets illustrate different geometry choices. To compare runtimes under identical constraints, enter matching values for all methods.

Switching methods preserves your edits. **Restore 5 × 5 defaults** restores the selected method's settings. Other graphs keep the general search defaults.

For Direct with CSS checks and distinct ancillas, small-chip searches at d ≥ 3 can reject some short logical errors during SAT. The solver looks for a pair of anticommuting logical operators. Single-qubit errors with equal syndromes must have the same commutation signs with that pair. It permits degenerate stabilizers and does not require a check to use every neighbor. The full distance check still runs on candidates.

## From PCM through Encoding to Circuit

Open **Encoding** with the selected PCM and placement. The product input is selected for compatibility with existing memory experiments. To test a physical encoder, select **Hardware-aware encoding** or a verified variant, adjust the shared noise settings, then choose **Build input**. Inspect A and B separately or export **Encoding JSON**. The first preview includes the sites required by the placement. Additional flags allocated by the later schedule may increase the combined footprint. In **Analysis**, choose **Edit** next to Encoding to change the input while keeping a compatible schedule. A new noise setting or preparation clears the current LER and circuit distances.

Circuit starts with the method selected in PCM. Direct starts with Basic syndrome extraction and a joint three-round schedule. Bridge, Tangled and Mixed start with their respective CX schedules. You can still choose a compatible alternative.

The method determines which routes SAT can use. The circuit follows the actual assignment for each check. For example, a Mixed search can yield a placement that uses only Bridge checks. Circuit keeps the Mixed method and shows the Bridge checks it will run. No extra contacts are introduced to force a mixture.

In each of three rounds, Direct checks use a single syndrome ancilla and Bridge checks use their assigned trees. Both are read once. Tangled checks use two readings of the pair and a conditional Pauli frame update. **Parallel checks** and **One check at a time** change the order without changing these assignments. For placements with Tangled checks, the optional CZ schedule reads every check twice in a single schedule.

For the 5 × 5 Mixed example, S1 uses Tangled and S2–S6 use Bridge. A single decoder uses the syndrome history, bridge readouts and differences between Tangled readings together. Placement exports preserve `pcmMethod`. The default **Circuit** and **Analysis** exports include `plan.checkGroups`. Each group lists the route kind, zero-based PCM row indices and number of readings per check per round. The existing plan IDs `basic`, `routed` and `geher` still identify the Basic, CX and CZ schedules.

### Group resets and measurements

In **Circuit**, choose your protocol and schedule, then enable **Group resets and measurements** and click **Plan circuit**. The option starts off. It belongs to the circuit, so changing the noise model or decoder later leaves the plan fixed. To try it on the 5 × 5 examples, first use **5 × 5 example · Set max to 4** for Bridge or **Set max to 3** for Tangled.

The planner tests earlier and later batches within each round. It keeps the same placement, two-qubit layers, gate order on every wire, and both Tangled readings before any conditional frame update. Reusing a site requires a measurement before its next reset. **One check at a time** and adaptive Flag-Bridge only group operations within a check. Independent sites can reset and measure in the same layer. The model assumes the hardware permits these simultaneous operations.

The summary compares the original and grouped schedules after converting both to the SI1000 native gate set. **Plan layers** counts the layers in the circuit drawing. **Total physical layers** counts the converted layers, including basis changes. Each **resonator noise location** is one live qubit exposed to the extra SI1000 channel in a reset or measurement layer. These are opportunities for error. Preparation and final data readout enter the fixed memory experiment in Analysis. The adaptive comparison covers one full sweep and preserves all early stopping points.

Studio minimizes an estimate of waiting noise among the schedules it tries. Ordinary idle has rate `p/10` and the extra channel has rate `2p`, so the score is `idle_locations + 20 × resonator_idle_locations`. The planner requires a lower score and no increase in either the number of reset/measurement layers or the extra channel count. Otherwise it retains the original. This heuristic can add gate layers. Check LER with the intended noise model, especially for SD6, which has no extra resonator channel. Grouping makes no claim about fault tolerance or circuit distance.

#### Run the circuit planner locally

Use the [web checkout](#run-a-search-locally) with Node.js 22.12 or newer. Both the browser and CLI use the same grouping logic. To isolate the change, group a copy of the exact circuit you saved.

```sh
node EasyQECC/studio/schedule.mjs placement.json > circuit.json
node EasyQECC/studio/schedule.mjs circuit.json --align > grouped.json
node EasyQECC/studio/analyze.mjs circuit.json --model si1000 --p 0.001 --shots 100000 --seed 0 --decoder lut-bp > before.json
node EasyQECC/studio/analyze.mjs grouped.json --model si1000 --p 0.001 --shots 100000 --seed 0 --decoder lut-bp > after.json
```

Supply a trusted **Circuit JSON** or **Report** to preserve its exact input schedule. You may also pass `--align` to `analyze.mjs` directly. A repeated `--align` keeps the original `plan.alignment.before` and `after` comparison. Old analysis and distance results are discarded. `schedule.mjs --help` lists protocol and strategy choices. Specifying either, or selecting a ranked placement with `--solution 1`, rebuilds a schedule. Adaptive Flag-Bridge uses its own decoder, so omit `--decoder` for that experiment.

## Local distance

Studio provides **Verify code distance** under the matrix in PCM and Circuit, plus **Compute distances** in Analysis. It runs [DistQLDPC2 at 2d3b2ac](./cc/NOTICE) in a separate WebAssembly worker. The interactive SAT search retains its existing candidate checks. An imported distance is a claim until verified.

- **Code distance** counts physical data sites in a nontrivial logical Pauli. The word under the result is in PCM column order. CSS inputs use the library's CSS connected-cluster search. For mixed Paulis, the ideal data-only test described below uses the full circuit engine.
- **Circuit A and B** count the fewest independent allowed fault locations that leave every detector unchanged and flip at least one requested logical observable. The two memory experiments test complementary logical bases. Each has its own initial conditions and measurements. Circuit distance does not depend on the decoder or the number of samples. A specific decoder can fail even when the available information would permit recovery.
- **Undetected faults** gives a witness in each basis and the one-based line numbers in the corresponding CC download. For example, IX on q16, q17 means identity on 16 and an X error on 17 at the same noisy two-qubit operation. The measurement probabilities set the supported faults. A zero channel contributes no faults. Noiseless mode still verifies the code.
- Each CC run has a 600-second budget. Completed results require a matching lower bound and a verified witness. An interrupted search can report a lower bound and an optional verified upper bound. A hard abort may have no result. **No logical fault** means the allowed channels cannot produce an undetected logical flip in this experiment.
- Changing the plan, preparation or noise clears circuit distances. A verified code result stays associated with its PCM. Adaptive Flag-Bridge branches on measurement results and has no fixed A/B Stim representation here. Its code can still be verified in the first step.

### Initial state

The method in Encoding applies to LER, the two Stim files and circuit distance. Each basis fixes k commuting logical observables. These are memory tests of known eigenstates. They do not implement fault-tolerant encoding of an arbitrary unknown input.

| Initial state | What happens before the scheduled rounds | First syndrome checks |
|---|---|---|
| Product state | Reset the data in the selected product basis and include its noise. The first scheduled round projects the data. | Only predictable products of the generators. Other syndromes can be random even in a perfect run. |
| Ideal encoded state | A noiseless Clifford prepares the +1 eigenspace of every specified stabilizer and the chosen logical observables. No extra physical time, location or routing cost is charged. | Every generator is predictable. |
| Noisy projection | Prepare the data in the product basis, repeat the first extraction round with its actual faults and update a virtual Pauli frame. Keep every shot. | Check compatible products during projection and all generators at the start of the scheduled experiment. |
| Hardware-aware encoding | Reset data and temporary sites. Run the routed, noisy Clifford for the selected logical basis. No projection or verification round is added. | Every generator is predictable in the absence of faults. |
| Hardware + 1 verification pass | Check each known logical value on the graph after the physical encoder. Reject any nonzero verifier bit. | Check every initial generator and use the additional verifier detectors. |
| Hardware + 2 verification passes | Check each known value twice, choosing equivalent representatives with a fault screen. Accept only when all verification bits are zero. | Same as one pass. |

The ideal preparation is an uncosted reference. The projected preparation uses the scheduled sites and extra readouts, including flags, bridges and Tangled frame updates. The additional correction for each independent negative syndrome has unit syndrome on that row and commutes with both logical bases. This gives the target code state in the noiseless limit. A preparation fault or a wrong measurement can still affect the experiment. All encoded options check for inconsistent stabilizer signs.

Final readout measures the data in the selected basis in every case. When the standard basis pool lacks a complementary pair, Studio uses stabilizer elimination to complete one. This can leave a basis with no independent terminal check. The readout warning reports blind single flips.

### Hardware-aware encoding

In **Encoding → Method**, choose **Hardware-aware encoding**. Use **Encoding circuit → View gates** to step through basis A or B. The map highlights the physical operations in the selected layer. The transcript can include noise. Its zero-based wire indices refer to the project's ordered hardware vertices. The counters describe the encoder alone, except for the combined site count. **A.encoding.stim** and **B.encoding.stim** stop before extraction. Use the full memory circuits for distance or logical error analysis.

The compiler keeps the final data placement fixed. It starts from the signed stabilizers and the selected positive logical eigenvalues. It combines consecutive CX gates with the same target, routes the parity over a weighted shortest-path tree, and checks the reversible map on arbitrary data with clean helpers. Paths use fixed edges and optional edges already selected by the experiment. Disconnected routes and conflicting optional couplers are rejected. A route can borrow an otherwise unused chip site. The summary lists those extra sites.

Data and temporary wires reset together. Each helper returns to zero in the ideal circuit and is released after its last operation. A later ancilla starts with a fresh reset. The compiler preserves each wire's gate order, schedules disjoint operations together and cancels adjacent H pairs before applying noise. SI1000 uses CZ with explicit basis changes. SD6 uses CX. Custom starts with CX for a new placement. An imported CZ boundary can retain the Gehér convention. Independently compiled hardware prefixes keep their gate basis when scheduling. Gate and wait durations apply when timing is enabled. Encoder faults enter the same detector model, decoder and CC search as extraction and readout.

These circuits prepare known logical eigenstates without a verification or postselection step. One reset or gate fault can become an undetectable logical error even if the code has distance three. The hardware option requires a fixed extraction circuit. Adaptive Flag-Bridge has its own preparation and exit conditions.

### Verified preparation and acceptance

This EasyQECC extension verifies a known +1 state. It is independent of the Boris extraction schedule. The user can also combine it with a fixed Basic, Bridge, Tangled or Mixed schedule. Adaptive Flag-Bridge keeps its own ideal boundary and requires a separate adaptive simulation.

For each chosen logical word the compiler multiplies by compatible positive check rows, retaining at most 256 distinct signed-equivalent representatives. It looks for a tree of non-data sites that can touch the support. Each tree is reset, entangled from its root, coupled to the data, uncomputed and read. The root reports the logical parity and the other measurements test the uncomputation. If no such tree is available, a routed parity network can use data as intermediate wires and restores them in the noiseless circuit.

With two passes, the initial pair favors low gate count and different supports. The compiler propagates all single encoder Pauli faults to the input boundary and compares their check and logical signs to the identity and single data errors. It tries to detect more ambiguous signatures with an equivalent pair at no greater two-qubit cost. This screen ignores faults during verification and extraction. Only the distance computation on the full noisy memory circuit checks those locations. The screen adds no hypothetical readouts to the decoder.

The prediction in Encoding marginalizes the independent Pauli response columns over the verification bits. It uses the Walsh transform for up to 18 bits. For larger sets, Analysis still measures acceptance by sampling. Each attempt completes the whole preparation and all verification passes. Only verifier detectors can reject an attempt. Subsequent syndrome detectors, final readouts and decoder predictions do not affect acceptance.

- Acceptance is the accepted count divided by attempts. Attempts per accepted input is its reciprocal. Expected preparation cost includes retries and excludes classical response delay.
- LER is the failure count divided by the accepted count. LUT coverage is also computed over accepted shots. Both acceptance and LER use 95% Wilson intervals. If no inputs survive, LER and attempts per acceptance are undefined.
- Circuit distance is the minimum number of physical fault locations that evade every detector including the verifier and flip a logical outcome. A higher circuit distance alone does not determine the LER of a particular decoder.

**State before correction** is a model diagnostic on a copy of the physical preparation. The exported encoding JSON includes `input_state` when the combined number of verifier bits, PCM rows and chosen logical observables fits in 18 bits. All three probabilities are conditional on acceptance. They count the exact target state, a nonzero stabilizer syndrome, and a wrong logical value with all checks satisfied. They sum to one up to rounding. A correctable Pauli may put the input outside the code space. Only Analysis measures the failure probability after decoding. Ideal probes used for this prediction are excluded from the physical circuit, resource counts and decoder inputs.

### Reproduce a distance check locally

Use Node.js 22.12 or newer. Use the [web checkout](#run-a-search-locally) with the included WASM. The [Boris example](./examples/boris.json) fixes the PCM and placement on a 5 × 5 grid with diagonal edges. The planner generates a fresh circuit. For a PCM file, write one Pauli word per line. The optional export directory also receives the diagnostic data-only Stim file for a mixed Pauli code.

```sh
node EasyQECC/studio/encode.mjs EasyQECC/studio/examples/boris.json --model si1000 --p 0.001 --preparation verified --export-dir prefix > input.json
node EasyQECC/studio/schedule.mjs input.json --protocol boris --strategy joint --align > circuit.json
node EasyQECC/studio/distance.mjs circuit.json --export-dir full > distance.json
node EasyQECC/studio/analyze.mjs circuit.json --decoder lut-bp --seed 0 --shots 10000 > estimate.json
```

The encoding, analysis and distance commands accept `--preparation product|ideal|projected|hardware|verified-once|verified`. The last two run one and two verification passes respectively. A saved report restores its choice. Old files default to product. For a saved placement without a schedule use `distance.mjs placement.json --code-only` or `encode.mjs placement.json` to compile a physical prefix without an extraction plan. Noisy projection defers its circuit until the first round is available. The encoder CLI defaults to hardware for new placements. Include `--geher` to request the CZ input convention under Custom. All three tools accept `--noise settings.json` in place of model and rate options. The optional `--limit` in the distance command is per search and can shorten the 600-second cap. A value of zero exercises the incomplete-result path.

A.stim and B.stim retain the original feedback and basis rotations. A.cc.stim and B.cc.stim are equivalent full-solver inputs. The translator carries record-controlled Paulis into later measurement parities, expands ideal gates unsupported by the parser, and leaves the noisy channels in place. SHA-256 digests identify both forms. Run the native binary in the DistQLDPC2 checkout after replacing the paths below.

```sh
cargo build --release --locked
./target/release/distqldpc -cpu-lim=600 -v /path/to/code/direct/code
./target/release/distqldpc-ext --circuit --cc-profile=full --cpu-lim=600 /path/to/test-stim/A.cc.stim
./target/release/distqldpc-ext --circuit --cc-profile=full --cpu-lim=600 /path/to/test-stim/B.cc.stim
```

### Why the mixed Pauli code probe works

Conjugate independent generators to positive Z operators on distinct pivot qubits. Entangle each of the k remaining inputs with its own noiseless reference. Apply the inverse Clifford to encode the data, place a single depolarizing channel on each data qubit, decode ideally, undo the Bell pairs and measure. Pivot flips detect an anticommuting Pauli. For a commuting error the 2k Bell bits are all unchanged exactly when its induced logical Pauli is identity. A Y event costs one location, just like X or Z. The minimum undetected logical fault weight therefore equals the original stabilizer code distance. The result is checked for commutation and nonmembership in the original stabilizer span. The reference wires and ideal encoder belong only to this diagnostic.

## Noise models

In **Analysis**, select a noise model before estimating LER. Editing it clears the current estimate and any attached circuit distances. **Previous estimates → Restore** recovers the settings and LER of a prior run on this plan. The compiled Stim files and the local decoders use the same noise locations.

| Model | 1Q | 2Q | Reset | Readout | Idle per unused live qubit |
| --- | ---: | ---: | ---: | ---: | --- |
| SD6 | p | p on CX | p | p | p |
| SI1000 | p/10 | p on CZ | 2p | 5p | p/10 plus the resonator rule below |
| Custom | 0.00001 | 0.001 | 0.001 | 0.001 | Timed or fixed by the user |
| Noiseless | 0 | 0 | 0 | 0 | 0 |

The default is SD6 with p = 0.001. The presets follow [Gidney et al., Tables 1 and 2](https://arxiv.org/pdf/2108.10457#page=4). SD6 uses CX and SI1000 uses CZ. Both prepare and measure in Z. Analysis adds the needed basis changes as noisy single-qubit gates, keeping the original extraction order and couplers. This can increase physical depth. Gates and waits use uniform Pauli depolarization. Reset and readout use bit flips after initialization and before measurement.

In SI1000, a layer with one or more resets or measurements adds one independent 2p depolarizing channel to each other live qubit, even one doing a gate. An idle qubit can get both channels. The probability of either channel is shown separately. The simulator accepts each physical probability from 0 through 0.5, so SI1000 accepts p up to 0.1.

### Set Custom idle noise

1. Leave **Auto idle from timing** on and enter one effective coherence time T in µs. The initial value is 100 µs.
2. Set the 1Q, 2Q, reset and readout durations in ns. The example values are 20, 40, 500 and 500 ns. Set the corresponding gate and readout error probabilities as decimals. These are independent inputs.
3. Expand **Individual gate times** to override H, S, S†, H_YZ, CX, CY or CZ. Blank fields inherit the group duration. Zero duration leaves the specified gate error in place.
4. Check the full-wait probabilities, then press **Estimate LER**. Turn off auto idle to enter one fixed idle probability per unused live wire per layer.

Parallel pulses start together. Each layer lasts as long as its longest operation. A live qubit that finishes early waits for the remainder. An unused live qubit waits for the full layer. Wires released by measurement and helpers awaiting initialization incur no waiting noise. A Pauli frame update takes no physical time. Adaptive Flag-Bridge reports averages over the paths actually taken.

For a wait of t ns, the simulator applies a one-qubit depolarizing channel with probability `1 − exp(−t / (1000 × T))`. This uses the single-time-constant approximation from [Surf-Stitch §5.1](https://par.nsf.gov/servlets/purl/10383202#page=9). At T = 100 µs, a 500 ns wait gives 0.4988%. A 40 ns gate next to that readout leaves 460 ns of waiting, giving 0.4589% in addition to its gate error. Use calibrated times when available. The approximation omits separate T1 and T2 dynamics, leakage and correlated faults.

Custom uses the gates in the plan. The Gehér CZ protocol retains its depolarizing reset, readout flip and post-measurement depolarization. For compatibility with old CX reports, fixed idle includes a reserved frame-only tick when present. The timed mode and named presets give virtual frames no separate time step.

**Report** includes `report.noise` and `report.runs[].timing`. Timed runs record `elapsed_ns` for the experiment and `idle_qubit_ns` summed over qubits. **Open placement** restores the noise settings from a report or a project saved in Analysis, checks placement and asks for a fresh circuit. A saved circuit can also be reused directly in the terminal.

### Repeat an analysis locally

Use the same checkout as [Run a search locally](#run-a-search-locally). Download **Circuit JSON** or **Report** from Studio. Use a trusted local export. The runner checks placement and physical gate conflicts, recomputes readouts and starts a fresh estimate. It carries over the saved shots, seed and decoder unless overridden. An explicit model selects its defaults. With no model argument it reuses saved noise, falling back to SD6 at p = 0.001.

```sh
node EasyQECC/studio/analyze.mjs circuit.json --model si1000 --p 0.001 --shots 100000 > si.json
node EasyQECC/studio/analyze.mjs report.json --noise custom.json > timed.json
node EasyQECC/studio/analyze.mjs report.json --model noiseless > clean.json
```

For `--noise`, supply a downloaded report or a JSON file with the settings below. To use a fixed probability, replace the entire `timing` field with `"idle": 0.0002`.

```json
{
  "model": "custom",
  "single_qubit": 0.00001, "two_qubit": 0.001,
  "reset": 0.001, "measurement": 0.001,
  "timing": {
    "coherence_us": 100,
    "durations_ns": {"single_qubit": 20, "two_qubit": 40, "reset": 500, "measurement": 500},
    "overrides_ns": {"CX": 60, "S": 0}
  }
}
```

## Compare lookup decoding with BP and OSD

After **Plan circuit**, open **Analysis → Decoder** and press **Estimate LER** with one of the following options. Keep the circuit, rates, shot count and seed fixed to compare decoders on the same detector samples.

- **LUT · up to 2 events** predicts no logical flip when the table has no matching entry.
- **LUT → BP + OSD-0** sends only missing patterns to the same decoder as **BP + OSD-0**. Every lookup hit stands, including a prediction of zero flips.

The hybrid result includes **LUT alone** on the same shots. **Fixed** counts failures that became successes. **New errors** counts successes that became failures. The exported `run.lut` records these counts as `rescued` and `added_failures`. The hybrid failure count equals `lut_only_failures - rescued + added_failures`. The simulator uses the true logical outcome only to score the predictions.

The table maps the full detector record to a predicted logical flip mask. It uses whichever detectors the circuit defines, including bridge and flag readings, differences between Tangled readings, syndrome changes and final data parities. It never sees the sampled logical outcome. Each basis gets its own table.

The hypotheses are no events, one event, or two distinct independent terms in the circuit's detector error model. Terms with identical effects are merged first. For probabilities p and q, the relative weights are 1, p/(1−p), and p/(1−p) × q/(1−q). Sum weights for identical detector and logical masks, then choose the logical mask with the most weight. Numerical ties favor the smallest mask, with L0 as the low bit. Larger models use a single-event index to construct the same rows on demand.

All shots count toward LER. A hit can also fail if the most likely logical mask is wrong. The two-event cutoff does not guarantee correction of two physical faults. These choices apply to fixed circuits. Adaptive Flag-Bridge keeps its separate lookup and experiment boundaries.

## Try the five-qubit code

**Run 5-qubit demo** starts a live SAT search. The preset gives the solver a 5 × 5 grid, a minimum of five data qubits, k ≥ 1 and d ≥ 3. It allows one bridge per check and sets **Max shared ancilla** to **3**, so up to four checks can use a site. CSS checks are optional. There are zero extra flags and the search budget is ten seconds per size. SAT chooses the matrix, data sites and measurement routes.

In a test run, the solver found a non-CSS `[[5,1,3]]` code with four Bridge checks on seven physical sites. A split blue and orange circle marks a qubit that measures one check and acts as a bridge for another. Select a matrix row to see the roles for that check. Choose **Encoding → Extraction → Plan circuit → Analysis → Estimate LER** to continue. The displayed code distance applies to the PCM. Choose **Compute distances** in Analysis to compare it with both memory experiments.

## Run a search locally

Use Node.js 22.12 or newer and Git. The runner needs the shared files one directory above `studio/`. The following commands fetch the EasyQECC web distribution and run the demo without a browser. No npm packages are needed.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/guluchen/guluchen.github.io.git easyqecc-web
cd easyqecc-web
git sparse-checkout set EasyQECC
node EasyQECC/studio/synth.mjs --bridge-demo > placement.json
```

To run your own search, select **Synthesize** in Studio, choose a graph, set **Seconds per n** and choose **Search options → Save search settings**. The file includes the graph and search parameters. The integer `request.max_shared_ancilla` ranges from 0 to 255. Older files with `distinct_ancilla: true` still require disjoint sites. An explicit legacy `false` preserves unrestricted sharing. Save it as `search.json` in the checkout and run the following command.

```sh
node EasyQECC/studio/synth.mjs search.json > placement.json
```

Progress goes to the terminal. On success, open **⋯ → Open placement** in Studio and select `placement.json`. The site checks the placement on import. Code distance is labelled as imported. The terminal can keep running when you close the browser tab.

Exit code 0 means a placement was found. Exit code 2 means the run returned no placement. Check the JSON for timeouts and other limits before concluding that a search was exhaustive. Exit code 1 indicates a configuration or execution error.

## How the search grows

Each search starts with the selected measurement geometry. Select **CSS checks only** to require each row to use only X or only Z on the data it touches. Otherwise the solver can mix Pauli types.

1. **Min. data** sets the starting n. The code parameters also require n ≥ k_min + 2(d_min − 1). Studio skips sizes below that bound.
2. At each n the solver uses m = n − k_min checks. It keeps the selected measurement geometry, k and d thresholds, flag count and sharing rules. It tries the next n after an exhausted search or a limit with no result.
3. Search stops at the first size with a result or at the hardware upper bound. The bound counts usable sites, reserved flags, ancillas and available couplers. A timeout leaves that size unresolved. The first result may therefore be larger than the smallest feasible code.

Expand the size history to inspect individual attempts. Use **Search options → Use fixed n and m** for a single size or a different check count. In Bridge, Tangled and Mixed searches, individual checks may still use Direct geometry. The per-check **Route** column shows what was used.

To serve the entire web interface from the same checkout, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [local Studio](http://127.0.0.1:8000/EasyQECC/studio/).
