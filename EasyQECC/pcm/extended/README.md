# Extended Auto PCM catalogue

This directory contains 3,860 fixed matrices with maximum check weight 7–32. The [QEC Challenge snapshot](https://github.com/unitaryfoundation/qldpc-challenge/tree/f7e24726b77b5443f3eb35654bc438c8c2eec6e9) supplies the Pauli checks, authors and [distance certificates](https://github.com/unitaryfoundation/qldpc-challenge/tree/f7e24726b77b5443f3eb35654bc438c8c2eec6e9/certs). Each exported PCM credits the original contributors and records the conversion from support lists to Pauli strings. See the [Apache 2.0 license](../LICENSE.txt).

The supplement requires an exact certificate consistent with the submitted distance. Upper bounds alone do not qualify. At least one physical site must remain for a helper on a graph with at most 256 sites. Four otherwise eligible submissions exceed the browser limit of 256 checks. The original weight 4–6 catalogue remains separate.

Auto PCM reads only the index bands that overlap the data and weight limits. File names use inclusive upper bounds for each band. For example, `n32-w8.json` contains matrices with at most 32 data qubits and maximum weight 7 or 8. Each entry identifies one JSON pack containing the original matrix as downloadable text. Every Y occupies one site. The planar flag refers to the Tanner graph of the supplied checks. Use that filter only when the placement contracts disjoint connected helper groups on planar hardware. Tangled, Mixed and shared helpers do not require that property.

## Rebuild and verify

Use Python 3.10 or newer with NetworkX and Node.js 22. From the Pages repository root, run the following commands with the QEC Challenge checkout at the revision above.

```sh
python3 scripts/build-easyqecc-extended.py /path/to/qldpc-challenge
node scripts/test-easyqecc-extended.mjs
```

The generator checks the input digest, commutation, rank, column indices, author attribution, check weight and planar status. The test reads the resulting packs, checks all matrices, compares the geometric limits with the connected-group enumerator and exercises the site worker on weight 8 and 32 examples. The placement solver decides feasibility of the complete matrix for the selected hardware and constraints.
