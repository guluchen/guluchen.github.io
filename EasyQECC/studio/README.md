# EasyQECC Studio

[Open the workspace](https://guluchen.github.io/EasyQECC/studio/) · [Run the Bridge demo](https://guluchen.github.io/EasyQECC/studio/?demo=bridge)

Studio searches for a parity-check matrix (PCM) and a placement on a connectivity graph. You can then plan syndrome extraction and compare logical error rates on the same circuit. The browser and the terminal runner use the same WebAssembly solver. Your graph and results stay on your machine.

## Try the five-qubit code

**Run Bridge demo** starts a live SAT search. The preset gives the solver a 5 × 5 grid, a minimum of five data qubits, k ≥ 1 and d ≥ 3. It allows one bridge per check and shares ancillas between checks. CSS checks are optional. There are zero extra flags and the search budget is ten seconds per size. SAT chooses the matrix, data sites and measurement routes.

In a test run, the solver found a non-CSS `[[5,1,3]]` code with four Bridge checks on seven physical sites. A split blue and orange circle marks a qubit that measures one check and acts as a bridge for another. Select a matrix row to see the roles for that check. Choose **Extraction → Plan circuit → Analysis → Estimate LER** to continue. The displayed code distance applies to the PCM. Circuit distance requires a separate check.

## Run a search locally

Use Node.js 22.12 or newer and Git. The runner needs the shared files one directory above `studio/`. The following commands fetch the EasyQECC web distribution and run the demo without a browser. No npm packages are needed.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/guluchen/guluchen.github.io.git easyqecc-web
cd easyqecc-web
git sparse-checkout set EasyQECC
node EasyQECC/studio/synth.mjs --bridge-demo > placement.json
```

To run your own search, select **Synthesize** in Studio, choose a graph, set **Seconds per n** and choose **Search options → Save search settings**. The file includes the graph and search parameters. Save it as `search.json` in the checkout and run the following command.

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
