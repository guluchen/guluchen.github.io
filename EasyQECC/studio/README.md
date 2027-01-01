# EasyQECC Studio

[Open the workspace](https://guluchen.github.io/EasyQECC/) · [Try verified encoding with Boris](https://guluchen.github.io/EasyQECC/?demo=boris) · [Classic workspace](https://guluchen.github.io/EasyQECC/classic.html)

Studio searches for a parity-check matrix (PCM) and a placement on a connectivity graph. The four steps are **PCM & placement → Encoding → Syndrome extraction → Analysis**. Prepare a known logical input, schedule the measurements and compare decoders on the same circuit. The browser and the terminal runner use the same WebAssembly solver. Your graph and results stay on your machine.

## Synthesize with SPACE

In **PCM → Synthesize**, choose a graph, a geometry and **Min. distance d**.
Press **Synthesize PCM** to start. The default **SPACE** engine (Stabilizer
Placement by Anticommutation-guided Column Extension) constructs the checks
and their placement together. It extends the PCM one data column at a time,
prioritizing pairs of rows that still anticommute. It stops at the first
verified code meeting the distance threshold (default 3). The reported
distance belongs to that code. Larger distances or smaller placements may
still be possible. A timeout or resource limit leaves feasibility open.

Try [Direct](https://guluchen.github.io/EasyQECC/?method=direct),
[Bridge](https://guluchen.github.io/EasyQECC/?method=bridge),
[Tangled](https://guluchen.github.io/EasyQECC/?method=tangled) or
[Mixed](https://guluchen.github.io/EasyQECC/?method=mixed). Direct uses one
ancilla adjacent to all data in its check. Bridge allows an adjacent helper.
Tangled allows a pair of ancillas with two shared data contacts. Mixed can
choose any of these routes per check. Direct rows remain legal in all modes.

SPACE chooses the number of data sites and checks, encodes at least one
logical qubit and reserves each helper for one check. Each search has one
time budget (default 30 seconds). Select **Search engine → SAT** for explicit
sizes, sharing limits or several solutions.
**Place PCM** retains its separate solver for existing codes.

**CSS checks only** is optional. When enabled, SPACE requires every
stabilizer to be X-type or Z-type. It rejects three-axis columns and
inconsistent row types while extending the PCM. A column may still swap
X and Z when constructing the final CSS representative. This requirement
never relaxes. It applies to each resulting stabilizer, including the
product of local factors in a Tangled check. To combine both constraints,
try IQM Emerald 54, Bridge, minimum distance 3 and one flag per check.

**Flags / check** defaults to zero. Try Bridge on the 5 × 5 grid with
minimum distance 3 and one flag per check. SPACE maintains a bipartite
matching between active stabilizers and available flag sites. It can
reassign flags as data and helpers occupy new sites. Each check needs
the specified number of distinct neighbours of its primary ancilla.
They must all touch the same primary even when a row has two helpers.
Data sites, mandatory Tangled corners and helpers are unavailable.
When the matching fails, later columns can only restrict the choices
further, so SPACE backtracks. Search statistics count matching checks
and branches rejected by flag constraints, including site capacity.
The placement reserves the wires. Fault tolerance still depends on
the extraction protocol, order of gates and decoder.

## Azure Quantum graphs

Open **PCM → Connectivity graph → Azure Quantum**. Expand the note next
to the graph selector for the Azure target ID and documentation.

| Target | Sites | Pairs | Interpretation |
| --- | ---: | ---: | --- |
| [IonQ Forte 1](https://guluchen.github.io/EasyQECC/?graph=ionq-forte-1) and [Forte Enterprise 1](https://guluchen.github.io/EasyQECC/?graph=ionq-forte-enterprise-1) | 36 each | 630 | [IonQ gate access](https://learn.microsoft.com/en-us/azure/quantum/provider-ionq) |
| [Quantinuum H2-1](https://guluchen.github.io/EasyQECC/?graph=quantinuum-h2-1) and [H2-2](https://guluchen.github.io/EasyQECC/?graph=quantinuum-h2-2) | 56 each | 1,540 | [Quantinuum gate access](https://learn.microsoft.com/en-us/azure/quantum/provider-quantinuum) |
| [Rigetti Cepheus-1-108Q](https://guluchen.github.io/EasyQECC/?graph=rigetti-cepheus-1-108q-azure) | 108 | 195 | [Azure target](https://learn.microsoft.com/en-us/azure/quantum/provider-rigetti), nominal design |

Ion-trap presets draw all possible two-qubit gate pairs on a schematic ring.
Select a qubit to see its partners. The graph leaves timing, parallelism
and routing inside the ion trap unspecified. On complete graphs, SPACE
can permute unused sites. It tries progressively larger subsets and keeps
the assignments of all active checks distinct. Direct checks already
reach every other site, so a Bridge or Mixed search can return all Direct
checks. Try Direct with minimum distance 3, CSS enabled and one flag per
check for an example with dedicated flags.

For Rigetti, the April 2026 *108Q Spec Sheet*, page 3, shows 195 adjacent
pairs in a 9 × 12 array. We count the depicted pairs independently of
the component count on page 1. The [Braket snapshot](https://guluchen.github.io/EasyQECC/?graph=rigetti-cepheus-1-108q)
has 107 sites and 193 links, omitting site 8 and its two links. Its
calibration stays attached to that snapshot.

These are local graph presets. Target availability depends on the Azure
workspace and region. The presets provide no live availability, calibration
or job submission. **Historical hardware** includes the [retired IonQ Aria 1](https://docs.ionq.com/user-manual/backends)
for comparison. [Pasqal’s analog targets](https://learn.microsoft.com/en-us/azure/quantum/provider-pasqal)
use programmable atomic registers and pulses, outside the fixed gate graph model.

## Choose a square grid

The 5 × 5 grid stays in **Featured**. Under **Connectivity graph → Square grids**, choose any side length from 6 through 20. Each site connects to its horizontal and vertical neighbours. The grid has no diagonals or wraparound. A site in row `r` and column `c` has ID `r × side + c`, starting at zero in the top left.

[6 × 6](https://guluchen.github.io/EasyQECC/?graph=grid-6x6) · [10 × 10](https://guluchen.github.io/EasyQECC/?graph=grid-10x10) · [15 × 15](https://guluchen.github.io/EasyQECC/?graph=grid-15x15) · [20 × 20](https://guluchen.github.io/EasyQECC/?graph=grid-20x20)

The links select a graph without starting a search. Zoom in to see site IDs on dense grids. The browser and terminal runner accept up to 400 physical sites. The SAT size controls allow at most 255 data qubits and 256 checks. Large searches can reach the time limit.

## SAT presets on the 5 × 5 grid

**Max shared ancilla** counts the extra checks allowed on each physical ancilla or flag. Set **0** for one check per site. Enter **1** for up to two checks per site, **2** for three, and so on. The same cap applies to syndrome roots, all bridge sites, both Tangled readouts and flags. Each check counts once, even when it is measured repeatedly. Data sites remain separate. Flags cannot double as measurement sites.

The solver keeps the limit at every size, even after a timeout. Results show the number of shared sites and the largest number of checks on one site. Once a placement is selected, changing circuit options does not move these sites.

Choose a method and press **Synthesize PCM**. On the 5 × 5 grid, choosing a method loads the settings below. Each link opens a ready-to-run form. The solver chooses the rows, sites and routes from scratch when you press the button. It tries larger sizes when needed.

| Method | Minimum n | CSS checks only | Max shared ancilla | Maximum bridges per check | Maximum weight |
| --- | ---: | --- | --- | ---: | ---: |
| [Direct](https://guluchen.github.io/EasyQECC/?engine=sat&method=direct) | 9 | Yes | 0 | 0 | n |
| [Bridge](https://guluchen.github.io/EasyQECC/?engine=sat&method=bridge) | 6 | No | 4 | 1 | n |
| [Tangled](https://guluchen.github.io/EasyQECC/?engine=sat&method=tangled) | 5 | No | 3 | 0 | n |
| [Mixed](https://guluchen.github.io/EasyQECC/?engine=sat&method=mixed) | 7 | No | 5 | 4 | 4 |

Each search uses k ≥ 1, d ≥ 3, zero flags, 30 seconds and at most 1,000 SAT models per size. It stops at the first accepted solution. The presets illustrate different geometry choices. To compare runtimes under identical constraints, enter matching values for all methods.

Editing any search field activates **Manual settings**. Switching methods now preserves all search values, including the ones you left untouched. Only the fields relevant to the new method are used. Choose **Restore Bridge defaults** (or the corresponding button for the selected method) to resume automatic presets. Changing the graph or task keeps explicitly edited values. Place PCM and other graphs default to **0** sharing.

For Direct with CSS checks and distinct ancillas, small-chip searches at d ≥ 3 can reject some short logical errors during SAT. The solver looks for a pair of anticommuting logical operators. Single-qubit errors with equal syndromes must have the same commutation signs with that pair. It permits degenerate stabilizers and does not require a check to use every neighbor. The full distance check still runs on candidates.

## Place a fixed PCM

Select **Place PCM**, choose the graph and pick **Direct**, **Bridge**, **Tangled** or **Mixed**. A bundled matrix, pasted rows or a loaded `.pcm` file keeps its original Pauli entries and column order. The solver chooses distinct data sites and per-row measurement contacts. Auto PCM also uses the selected geometry for each catalogue candidate on the public site.

| Geometry | Allowed on each row |
| --- | --- |
| Direct | One ancilla adjacent to every nonidentity column |
| Bridge | Direct or a connected group with up to one or two additional bridge qubits |
| Tangled | Direct or two ancillas sharing two data sites on that check |
| Mixed | Any of the three choices, independently per check |

**Max shared ancilla** initially allows zero additional checks per helper. To compare the geometries on the same code, choose **5 × 5 grid → Rotated surface [[9,1,3]]**. Keep this limit at zero and switch the geometry. The result shows the actual counts. All four choices permit an all-Direct placement.

**Auto · best placeable PCM** uses the catalogue distance and ranks by kd²/n. Direct keeps the original weight 4–6 indexes. Bridge, Tangled and Mixed also consider [QEC Challenge entries with exact distance certificates](https://github.com/unitaryfoundation/qldpc-challenge/tree/f7e24726b77b5443f3eb35654bc438c8c2eec6e9/certs) through weight 32. The displayed upper bound counts distinct external data neighbors after reserving flags. Tangled needs two common data sites. Mixed also considers connected groups up to the chosen bridge limit. Optional edges can raise the bound, and the solver must still check the complete placement and edge conflicts.

On the 5 × 5 grid with zero flags, Direct reaches weight 4, Tangled reaches 6 and Bridge or Mixed reaches 6 with one bridge or 8 with two. **Search options → Max. weight** and **Max. data n** apply only to Auto. Leave either blank to use the available range. Switching geometry retains explicit limits. An incomplete search cannot certify the highest-scoring placement.

**Auto with Bridge** shares one time limit across the ranked candidates. The first pass gives each search up to 0.3 seconds on graphs of at most 60 sites, or 0.7 seconds on larger graphs. Each new pass quadruples the allowance for unresolved candidates above the best placement found. A lone remaining candidate can use the remaining time.

When a slice ends during SAT solving, EasyQECC can resume the same CaDiCaL instance with its learned clauses on the next pass. Each PCM has its own solver and variable mapping. To bound memory, the worker keeps at most 32 paused instances with a combined limit of 524,288 variables and 2,097,152 original clauses, preferring smaller instances when full. An interrupted encoding or an evicted instance starts fresh on retry. Neither outcome excludes a PCM. Finishing or cancelling the run discards all solver state. **Best PCM found** means higher-ranked candidates remain unresolved. **Best placeable PCM** means the search ruled them out for these settings.

To try a weight 8 example on degree 6 hardware, choose **Place PCM → Trihex 3 → Tangled → Auto**. Set **Max shared ancilla** to 5 and leave the other fields at their defaults. The search can place [12-4-4](https://qecchallenge.com/codes/12-4-4.html) with eight Tangled checks. To compare geometries, set **Min. logical k** to 4 and **Max. data n** to 10. This admits [10-4-3-c](https://qecchallenge.com/codes/10-4-3-c.html), which also fits with Bridge or Mixed and up to two bridges per check. These inputs start a fresh search.

**⋯ → Methods & references** opens the sources for the current step. Before solving, the list reflects allowed geometries. After solving it follows the actual checks. The catalogue entry links to the submitted code. **All methods** includes software, file formats and related papers. The Bridge geometry uses [Yin et al.](https://arxiv.org/abs/2308.06428). The Tangled construction follows [Gehér, Crawford and Campbell](https://arxiv.org/abs/2307.10147). The optional [adaptive Flag-Bridge protocol](https://arxiv.org/abs/1909.07628) belongs to Extraction.

## From PCM through Encoding to Extraction

Open **Encoding** with the selected PCM and placement. New experiments use **Hardware-aware encoding**. Encoding gates, resets and idle errors count toward circuit distance and LER. Existing experiments keep their saved preparation. To change it, select a method and choose **Build input**. Inspect **X memory** and **Z memory** separately or export **Encoding JSON**. The first preview includes the sites required by the placement. Additional flags allocated by the later schedule may increase the combined footprint. In **Analysis**, choose **Edit** next to Encoding to change the input while keeping a compatible schedule. A new noise setting or preparation clears the current LER and circuit distances.

Extraction starts with the method selected in PCM. Direct starts with Basic syndrome extraction and a joint three-round schedule. Bridge, Tangled and Mixed start with their respective CX schedules. You can still choose a compatible alternative.

The method determines which routes the search can use. The circuit follows the actual assignment for each check. For example, a Mixed search can yield a placement that uses only Bridge checks. Circuit keeps the Mixed method and shows the Bridge checks it will run. No extra contacts are introduced to force a mixture.

In each of three rounds, Direct checks use a single syndrome ancilla and Bridge checks use their assigned trees. Both are read once. Tangled checks use two readings of the pair and a conditional Pauli frame update. **Parallel checks** and **One check at a time** change the order without changing these assignments. For placements with Tangled checks, the optional CZ schedule reads every check twice in a single schedule.

For the 5 × 5 Mixed example, S1 uses Tangled and S2–S6 use Bridge. A single decoder uses the syndrome history, bridge readouts and differences between Tangled readings together. Placement exports preserve `pcmMethod`. The default **Extraction** and **Analysis** exports include `plan.checkGroups`. Each group lists the route kind, zero-based PCM row indices and number of readings per check per round. The existing plan IDs `basic`, `routed` and `geher` still identify the Basic, CX and CZ schedules.

### Group resets and measurements

In **Extraction**, choose your protocol and schedule, then enable **Group resets and measurements** and click **Plan circuit**. The option starts off. It belongs to the circuit, so changing the noise model or decoder later leaves the plan fixed. Use the 5 × 5 strategy defaults to try it with Bridge or Tangled.

The planner tests earlier and later batches within each round. It keeps the same placement, two-qubit layers, gate order on every wire, and both Tangled readings before any conditional frame update. Reusing a site requires a measurement before its next reset. **One check at a time** and adaptive Flag-Bridge only group operations within a check. Independent sites can reset and measure in the same layer. The model assumes the hardware permits these simultaneous operations.

The summary compares the original and grouped schedules after converting both to the SI1000 native gate set. **Plan layers** counts the layers in the circuit drawing. **Total physical layers** counts the converted layers, including basis changes. Each **resonator noise location** is one live qubit exposed to the extra SI1000 channel in a reset or measurement layer. These are opportunities for error. Preparation and final data readout enter both physical memory experiments in Analysis. The adaptive comparison covers one full sweep and preserves all early stopping points.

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

## Download OpenQASM

After **Plan circuit**, open **OpenQASM** next to **Circuit JSON**. Choose a download directly, without running a distance test.

| Download | Included operations |
| --- | --- |
| **Encoding → OpenQASM → X memory** or **Z memory** | Input preparation for that logical basis, including any verification or projection. Ideal preparation may use nonlocal gates. |
| **Extraction → OpenQASM → Extraction only** | All rounds in the displayed schedule. Supply prepared data on entry and read the syndrome and flag bits on exit. |
| **Extraction → OpenQASM → X memory** or **Z memory** | Preparation, extraction and final data measurements. For adaptive extraction use OpenQASM 3 and the data-readout option. |

The default is OpenQASM 3.0. Fixed circuits also support 2.0. The adaptive full circuit checks the verification register before extraction. A first nonzero syndrome or flag stops the scan and starts one full retry. In each scan and retry register, bit 0 holds the syndrome, followed by bridge and flag bits. Ignore unvisited registers. The legacy ideal-recovery comparison offers only the extraction circuit in step 3.

Wire indices match the internal site indices. Comments identify hardware labels when they differ. Measurement bits follow acquisition order in fixed circuits. OpenQASM 2.0 uses individual one-bit registers for circuits with feedback. Frame updates become explicit Pauli gates. Barriers separate layers without specifying duration. Running these extra gates on hardware may add latency and errors.

Use the Stim downloads for simulated noise. OpenQASM contains ideal operations and comments identifying verification bits and output parities. Apply the decoder externally. The full memory files include preparation.

To regenerate a file from **Circuit JSON** or a saved **Report** in the [web checkout](#run-a-search-locally), run one of the following commands.

```sh
node EasyQECC/studio/qasm.mjs circuit.json > extraction.qasm
node EasyQECC/studio/qasm.mjs circuit.json --encoding X > input-X.qasm
node EasyQECC/studio/qasm.mjs circuit.json --memory Z --version 2 > memory-Z.qasm
```

## Local distance

**Encoding** displays `[[n, k, d]]` as soon as the PCM is available. The data count is n, the logical count is k = n − rank(H), and d is the code distance. A synthesized code reuses its exact Pauli search result. Built-in codes and the PCM library supply known distances. A custom PCM or saved placement gets a background check with [DistQLDPC2 at 1984b74](./cc/NOTICE) when you enter Encoding. The UI keeps working during this check. A reported distance in an imported file or a requested minimum is never sufficient evidence.

**Extraction → Plan circuit → Compute circuit distance** checks X memory and Z memory in separate WebAssembly workers. The circuit includes the input and final readout. Choose a noise model with positive fault rates in Encoding or Analysis. Expand **Stim files & solver details** to download both experiments or import results. **Analysis** shows a summary and a shortcut back to Extraction. You can estimate LER independently.

- **Code distance** counts physical data sites in a nontrivial logical Pauli. When available, the logical Pauli under **Distance details** follows PCM column order. For background checks, CSS inputs use the library's CSS connected-cluster search. For mixed Paulis, the ideal data-only test described below uses the full circuit engine.
- **X memory and Z memory** count the fewest independent allowed fault locations that leave every detector unchanged and flip at least one requested logical observable. The two memory experiments test complementary logical bases. Each has its own initial conditions and measurements. Circuit distance does not depend on the decoder or the number of samples. A specific decoder can fail even when the available information would permit recovery.
- **Undetected faults** gives a witness in each basis and the one-based line numbers in the corresponding CC download. For example, IX on q16, q17 means identity on 16 and an X error on 17 at the same noisy two-qubit operation. The measurement probabilities set the supported faults. A zero channel contributes no faults. Noiseless mode still verifies the code.
- Each CC run has a 600-second budget. Completed results require a matching lower bound and a verified witness. An interrupted search can report a lower bound and an optional verified upper bound. A hard abort may have no result. **No logical fault** means the allowed channels cannot produce an undetected logical flip in this experiment.
- Changing the plan, preparation or noise clears circuit distances. A verified code result stays associated with its PCM.

### Use the same encoding for QECC-Synth and Flag-Bridge

1. Start with a Bridge placement. Flag-Bridge requires distance three, a measured bridge or flag, tree or direct checks, and at most 16 independent checks within the table size limit.
2. In **Encoding**, choose hardware encoding with zero, one or two verification passes. The selected logical memory, placement, gate basis and noise model determine the preparation. A verified attempt enters extraction only if every verification bit is zero.
3. In **Extract**, select **QECC-Synth · fixed** for three rounds or **Flag-Bridge · adaptive** for a scan with one conditional retry. Both finish with the same data readout under the selected noise model. Change the protocol here to reuse the input. Replan before measuring distance or LER.
4. In **Analysis**, compare X memory and Z memory separately. Each LER is the fraction of accepted attempts with at least one wrong logical bit at the end of the protocol. Triggering a retry alone does not count as failure. The two protocols use different decoders.

[QECC-Synth](https://arxiv.org/abs/2308.06428) motivates the connected ancilla trees. [Lao and Almudever, Appendix A](https://arxiv.org/abs/1909.07628) motivates the adaptive sweep and lookup. EasyQECC stops the first sweep at the first nonzero check or flag, then measures the complete second sweep. Its LUT uses the triggering flags and the repeat syndrome. A miss or no trigger leaves the frame unchanged. EasyQECC adds the common encoder and a final readout decoder. It uses only compatible measured check products after the frame update, correcting the fewest possible flipped readout bits with ties resolved in data-column order. The physical decoder never sees the true data error or a perfect final syndrome.

Run these commands in the directory containing `schedule.mjs` with a saved placement. The CLI checks the preparation fingerprints for both schedules. `routed` remains the fixed tree schedule ID.

```sh
node encode.mjs placement.json --preparation verified --model si1000 --p 0.001 > encoding.json
node schedule.mjs encoding.json --protocol flag-bridge > adaptive.json
node schedule.mjs encoding.json --protocol qecc-synth > fixed.json
node distance.mjs adaptive.json --export-dir adaptive-results > adaptive-distance.json
node distance.mjs fixed.json --export-dir fixed-results > fixed-distance.json
node analyze.mjs adaptive.json --shots 100000 --seed 0 > adaptive-ler.json
node analyze.mjs fixed.json --shots 100000 --seed 0 --decoder bp > fixed-ler.json
```

| Adaptive result for each memory | Failure criterion | Search |
|---|---|---|
| `circuits[i].distance` | A logical flip with zero verification, first-sweep and terminal detector parities | DistQLDPC2 full CC on the accepted no-trigger path |
| `decoder_failures[i].weight` | An accepted logical failure after adaptive lookup and terminal decoding | Increasing physical fault weight over both reachable paths |

Each metric has up to 600 seconds per memory. Decoder search also stops at 200,000 retained states. Incomplete runs return proven bounds and any verified witness. Noiseless simulations skip both searches. Faults at a two-qubit gate cost one. Two verifier flips can cancel, so acceptance is checked on the combined record.

**Fault traces** identifies each phase. **Results** exports both metrics. The A and B files use the original basis order. Each `*.no-trigger.cc.stim` covers one accepted no-trigger path. A triggered path has different operations and can be replayed from the sweep template and fault records in `adaptive.json`. Sweep 0 denotes preparation, 1 and 2 denote extraction, and 3 denotes data readout. Rows and sites start at 0. A row of −1 marks a boundary fault. Layer and Stim line numbers start at 1.

For the **legacy comparison**, choose **Ideal encoded state** in Encoding, then **Flag-Bridge → Ideal recovery** in Extract. In the CLI use `--preparation ideal` in step 2 and `--protocol flag-bridge --exit ideal` in step 3. This tests both logical Pauli components together with ideal Bell references and ideal exit. Existing projects without an exit setting retain that score, with `no-trigger.cc.stim` and a single `decoder_failure`. New schedules default to `--exit data`, even when the input is ideal. Product input and noisy projection require a fixed extraction schedule.

### Initial state

For both physical protocols the method in Encoding applies to LER, the two Stim files and circuit distance. Each basis fixes k commuting logical observables. These are memory tests of known eigenstates. They do not implement fault-tolerant encoding of an arbitrary unknown input.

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

### X memory and Z memory

**X memory** tests whether the logical +1 eigenvalues of X survive. **Z memory** tests the corresponding Z values. These are two separate experiments on the same code and placement, with one result per logical qubit in each experiment. For k = 2, the targets are |++⟩L and |00⟩L. The physical readout can use a different Pauli on each data site. Expand **Stim readout mapping** under **Logical inputs** to see the original observable indices and their XORs.

The display respects pure X and Z logical representatives. With two mixed sets and no preferred frame, it calls the first set X. The second set spans the complementary logical observables. Studio combines its outcomes by binary row reduction so that Xᵢ anticommutes with Zᵢ and commutes with all other Zⱼ. Each combination uses only outcomes from the same shot in one basis. This invertible change of coordinates preserves the all-zero condition, the block error rate and the distance. It leaves the verifier checks, filenames, Stim bytes, raw observable order, seeds and decoder inputs unchanged. The download buttons show which memory test goes with each A or B file.

### Hardware-aware encoding

In **Encoding → Method**, choose **Hardware-aware encoding**, then **Build input**. The circuit appears automatically. On a phone, **View circuit** jumps past the settings. Select **X memory** or **Z memory** and scroll across the wires. Select a layer or move the slider. **Map & gates** shows the active sites and the matching operations, with optional noise. **Verify 1** and **Verify 2** jump to the enabled passes. Wire numbers match the zero-based Stim indices. R resets a wire to |0⟩ and M reads it in the Z basis.

Open **Noiseless output** above the circuit to inspect the signed stabilizer and logical expectations. EasyQECC checks the Clifford gates, measurements and frame updates of each compiled preparation with noise removed. Each encoded input must give +1 on every check and on the selected logical observables. A zero expectation means +1 and −1 occur with equal probability. For example, nine data resets alone fix the four Z checks of the rotated surface code while leaving the four X checks random. Product state intentionally allows this boundary. Its first extraction round establishes a syndrome reference.

Encoding JSON includes `noiseless` in file order. The `checks` array follows PCM rows and `logicals` follows raw Stim observable order. Deferred projection has no such results until its first round is available. The separate `input_state` estimate incorporates preparation errors and any verification acceptance condition.

The product option shows its local preparation gates. The ideal reference shows gate order without routing or timing. **A.encoding.stim** and **B.encoding.stim** stop before the scheduled memory rounds. Use the full memory circuits for distance or logical error analysis.

For **Noisy projection**, select **Build input** and then **View circuit** on a phone. Encoding previews one extra copy of the current first extraction round. **Prepare** jumps to the local input gates. **Measure** shows the projection round, including any flags or bridges. **Frame** shows how the readouts control virtual Pauli updates. The F column takes no physical time. Select **Map & gates** to inspect the exact Stim records. Every shot counts, including preparation faults.

Extraction reuses the preview when the settings match. Changing the protocol, order or reset and measurement grouping rebuilds the circuit. Use **View gates** in Extraction or Analysis to inspect the scheduled version. Each exported preparation is the exact beginning of its matching memory circuit. The full circuit already includes this preparation.

The compiler keeps the final data placement fixed. It starts from the signed stabilizers and the selected positive logical eigenvalues. It combines consecutive CX gates with the same target, routes the parity over a weighted shortest-path tree, and checks the reversible map on arbitrary data with clean helpers. Paths use fixed edges and optional edges already selected by the experiment. Disconnected routes and conflicting optional couplers are rejected. A route can borrow an otherwise unused chip site. The summary lists those extra sites.

Data and temporary wires reset together. Each helper returns to zero in the ideal circuit and is released after its last operation. A later ancilla starts with a fresh reset. The compiler preserves each wire's gate order, schedules disjoint operations together and cancels adjacent H pairs before applying noise. SI1000 uses CZ with explicit basis changes. SD6 uses CX. Custom starts with CX for a new placement. An imported CZ boundary can retain the Gehér convention. Independently compiled hardware prefixes keep their gate basis when scheduling. Gate and wait durations apply when timing is enabled. Encoder faults enter the same detector model, decoder and CC search as extraction and readout.

These circuits prepare known logical eigenstates without a verification or postselection step. One reset or gate fault can become an undetectable logical error even if the code has distance three.

### Verified preparation and acceptance

This EasyQECC extension verifies a known +1 state before extraction. It can be combined with Basic, Boris, fixed tree, Tangled, Mixed and adaptive Flag-Bridge schedules.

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

The encoding, analysis and distance commands accept `--preparation product|ideal|projected|hardware|verified-once|verified`. The last two run one and two verification passes respectively. A saved report restores its choice. Old files default to product. For a saved placement without a schedule use `distance.mjs placement.json --code-only` to test the code or `encode.mjs placement.json` to compile a physical prefix. The encoder CLI defaults to hardware for new placements. Include `--geher` to request the CZ input convention under Custom. All three tools accept `--noise settings.json` in place of model and rate options. The optional `--limit` in the distance command is per search and can shorten the 600-second cap. A value of zero exercises the incomplete-result path.

To preview a projection and export the preparation that goes with the final schedule, run the following commands in the Studio directory.

```sh
node encode.mjs placement.json --preparation projected --model si1000 --p 0.001 --preview > input.json
node schedule.mjs input.json > circuit.json
node encode.mjs circuit.json --preparation projected --export-dir projection > projection.json
```

For a bare placement, `--export-dir` also requests a preview. Omitting both flags defers projection until scheduling. The CLI checks that an unchanged schedule reproduces the preview and allows a changed schedule to regenerate the preparation. A saved circuit supplies its actual first round.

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

**[Device calibration and timing](device-models.md)** covers the three Amazon Braket snapshots from 2026-12-30 and the separate April Cepheus model. Select the matching chip in PCM to see its models. Each model identifies its sources and assumptions, including missing durations and the three temporary zero settings.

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

### End-of-protocol LER and sweeps

Each accepted attempt contributes one final outcome per memory. For adaptive extraction, both paths end with final data readout and decoding. The mean duration per attempt includes preparation on every attempt and includes extraction, any retry and final data readout only on acceptance. The legacy Bell comparison ends with ideal recovery.

**Estimate LER** evaluates the current setting. For SD6 or SI1000, change the exponent with the left arrow (÷10) and right arrow (×10), or tap the value to enter a decimal. Error rates appear in scientific notation. Input rounding is for display only. The simulator and exported data retain full numeric precision.

**Sweep p** evaluates 3, 5 or 9 positive probabilities, including the selected p. Three points use whole decades. The denser grids add intermediate values. With p = 1 × 10⁻³, the five points are 1 × 10⁻⁴, 3 × 10⁻⁴, 1 × 10⁻³, 3 × 10⁻³ and 1 × 10⁻². A grid near the model limit shifts to stay within range. Custom defines rates separately. Noiseless and p = 0 support a single estimate.

Choose **9 points · 1% steps** or pass `--sweep near` to inspect a possible crossing with the 1Q gate reference. With p = 2.6 × 10⁻⁵, this gives nine values from 2.496 × 10⁻⁵ to 2.704 × 10⁻⁵ in steps of 2.6 × 10⁻⁷. The grid shifts down near the model limit and always includes the selected p. While this mode is active, the plot, CSV and SVG only show matching points from this grid. The history retains other results. Select a wider sweep to show them again.

The plot combines completed points for the same placement, plan, input, noise model, decoder, shots and seed. A sweep reuses those points. Stop with **Cancel** and run it again to finish the missing values during this session. Inspect a point with touch, mouse or the arrow keys. This leaves the form and the selected p unchanged. The primary report stays at the selected p.

Both axes are logarithmic. Bars show pointwise 95% Wilson intervals. A hollow downward triangle marks the upper end of the interval when no failures were observed. The measured LER in the data remains zero. With no accepted inputs the LER and interval are undefined. The graph leaves a gap and CSV uses empty fields. A **Report** contains the single estimate in `report`, completed runs in `history` and matching plot data in `curve`. CSV includes the scoring boundary, actual seed, attempted and scored counts, failures and confidence bounds. SVG saves a standalone plot. For the same p grid, the starting seed is reused at each p. The second memory uses the next seed.

### Repeat an analysis locally

**Shots / basis** and the CLI option `--shots` accept 1 to 100,000,000 whole shots. The default is 10,000. X memory and Z memory each run the selected count. Verified encoding counts preparation attempts per basis. Only the legacy adaptive comparison uses a single count of complete trials. The simulator processes bounded batches. For a long browser run, keep the tab open or use **Cancel** to stop without saving a partial estimate.

Use the same checkout as [Run a search locally](#run-a-search-locally). Download **Circuit JSON** or **Report** from Studio. Use a trusted local export. The runner checks placement and physical gate conflicts, recomputes readouts and starts a fresh estimate. It carries over the saved shots, seed and decoder unless overridden. An explicit model selects its defaults. With no model argument it reuses saved noise, falling back to SD6 at p = 0.001.

```sh
node EasyQECC/studio/analyze.mjs circuit.json --model si1000 --p 0.001 --shots 100000 > si.json
node EasyQECC/studio/analyze.mjs circuit.json --model sd6 --p 0.001 --sweep 5 --shots 10000 > curve.json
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

All accepted shots count toward LER. A hit can also fail if the most likely logical mask is wrong. The two-event cutoff does not guarantee correction of two physical faults. These choices apply to fixed circuits. Adaptive Flag-Bridge uses its own syndrome and flag lookup, followed by terminal readout correction for physical memories.

## Run a search locally

Use Node.js 22.12 or newer and Git. The runner needs the shared files one directory above `studio/`. Fetch the EasyQECC web distribution with the commands below. No npm packages are needed.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/guluchen/guluchen.github.io.git easyqecc-web
cd easyqecc-web
git sparse-checkout set EasyQECC
```

To run a search locally, select **Synthesize** in Studio, choose a graph, set **Time limit (s)** for SPACE or **Seconds per n** for a SAT size search and choose **Search options → Save search settings**. The file includes the graph and search parameters. SPACE files set `request.synth.engine` to `space`. Files saved before the engine selector replay with SAT. The integer `request.max_shared_ancilla` ranges from 0 to 255. Older files with `distinct_ancilla: true` still require disjoint sites. An explicit legacy `false` preserves unrestricted sharing. Save it as `search.json` in the checkout and run the following command.

```sh
node EasyQECC/studio/synth.mjs search.json > placement.json
```

Progress goes to the terminal. On success, open **⋯ → Open placement** in Studio and select `placement.json`. The site checks the placement on import. Encoding checks the reported code distance automatically. The terminal can keep running when you close the browser tab.

Exit code 0 means a placement was found. Exit code 2 means the run returned no placement. Check the JSON for timeouts and other limits before concluding that a search was exhaustive. Exit code 1 indicates a configuration or execution error.

## How the SAT search grows

Each search starts with the selected measurement geometry. Select **CSS checks only** to require each row to use only X or only Z on the data it touches. Otherwise the solver can mix Pauli types.

1. **Min. data** sets the starting n. The code parameters also require n ≥ k_min + 2(d_min − 1). Studio skips sizes below that bound.
2. At each n the solver uses m = n − k_min checks. It keeps the selected measurement geometry, k and d thresholds, flag count and sharing rules. It tries the next n after an exhausted search or a limit with no result.
3. Search stops at the first size with a result or at the hardware upper bound. The bound counts usable sites, reserved flags, ancillas and available couplers. A timeout leaves that size unresolved. The first result may therefore be larger than the smallest feasible code.

Expand the size history to inspect individual attempts. Use **Search options → Use fixed n and m** for a single size or a different check count. In Bridge, Tangled and Mixed searches, individual checks may still use Direct geometry. The per-check **Route** column shows what was used.

To serve the entire web interface from the same checkout, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [local Studio](http://127.0.0.1:8000/EasyQECC/).
