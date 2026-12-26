# EasyQECC Studio

[Open the workspace](https://guluchen.github.io/EasyQECC/studio/) · [Run the Bridge demo](https://guluchen.github.io/EasyQECC/studio/?demo=bridge)

Studio searches for a parity-check matrix (PCM) and a placement on a connectivity graph. You can then plan syndrome extraction and compare logical error rates on the same circuit. The browser and the terminal runner use the same WebAssembly solver. Your graph and results stay on your machine.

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

## From PCM to Circuit

Circuit starts with the method selected in PCM. Direct starts with Basic syndrome extraction and a joint three-round schedule. Bridge, Tangled and Mixed start with their respective CX schedules. You can still choose a compatible alternative.

The method determines which routes SAT can use. The circuit follows the actual assignment for each check. For example, a Mixed search can yield a placement that uses only Bridge checks. Circuit keeps the Mixed method and shows the Bridge checks it will run. No extra contacts are introduced to force a mixture.

In each of three rounds, Direct checks use a single syndrome ancilla and Bridge checks use their assigned trees. Both are read once. Tangled checks use two readings of the pair and a conditional Pauli frame update. **Parallel checks** and **One check at a time** change the order without changing these assignments. For placements with Tangled checks, the optional CZ schedule reads every check twice in a single schedule.

For the 5 × 5 Mixed example, S1 uses Tangled and S2–S6 use Bridge. A single decoder uses the syndrome history, bridge readouts and differences between Tangled readings together. Placement exports preserve `pcmMethod`. The default **Circuit** and **Analysis** exports include `plan.checkGroups`. Each group lists the route kind, zero-based PCM row indices and number of readings per check per round. The existing plan IDs `basic`, `routed` and `geher` still identify the Basic, CX and CZ schedules.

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

In a test run, the solver found a non-CSS `[[5,1,3]]` code with four Bridge checks on seven physical sites. A split blue and orange circle marks a qubit that measures one check and acts as a bridge for another. Select a matrix row to see the roles for that check. Choose **Extraction → Plan circuit → Analysis → Estimate LER** to continue. The displayed code distance applies to the PCM. Circuit distance requires a separate check.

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
