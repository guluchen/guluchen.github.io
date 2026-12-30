# Device noise in EasyQECC

In **PCM**, select IQM Garnet 20, IQM Emerald 54 or Rigetti Cepheus-1-108Q. In **Encoding** or **Analysis**, pick a matching device under **Noise model**. SD6 remains the initial choice. **Model assumptions & sources** includes the temporary reset and readout settings and a download of the converted model. The settings travel with saved circuits and reports. A change to a noise setting clears the previous estimate and circuit distance.

These models simulate a circuit locally. They do not check current device availability or submit a hardware job. Each model is a Pauli approximation. Laboratory channels can include leakage, crosstalk, correlated faults and drift outside this model.

## Hardware, calibration and timing

| Model ID | Calibration or specification | Graph used for placement | 1Q pulse | CZ |
|---|---|---|---|---|
| garnet-20261230 | Amazon Braket Calibration, 2026-12-30 02:40 UTC | 20 qubits, 30 CZ pairs | 20 ns estimate | 40 ns estimate |
| emerald-20261230 | Amazon Braket Calibration, 2026-12-30 05:16 UTC | 54 qubits, 87 CZ pairs | Unknown | Unknown, optional effective 100 ns |
| cepheus-20261230 | Amazon Braket Calibration, 2026-12-30 13:32 UTC | 107 active qubits, 193 CZ entries | 40 ns from April | 60 ns from April |
| cepheus-202604 | Rigetti Cepheus-1-108Q Spec Sheet, April 2026, p. 1 | Uniform design medians on the 107-site graph | 40 ns median | 60 ns median |

The times in UTC are the Braket console update times supplied with the standardized JSON exports. The files themselves do not contain the update timestamp. The downloadable tables give derived rates, coherence times, wire IDs, sources and assumptions. The original exports and PDFs are excluded.

**All four models start with reset error 0, reset duration 0 ns and readout duration 0 ns.** These are temporary assumptions. Edit them under **Model assumptions & sources** to test their effect. Real readout error is still modeled. No reset time, reset fidelity or measurement duration is inferred from a repetition rate of 50 kHz or a [historical statement about active reset support](https://docs.rigetti.com/qcs/faq#does-cepheus-support-active-reset).

### IQM

Graph vertex i corresponds to Braket qubit i+1. A previous project using the 31-edge rectangular approximation keeps its original graph under **4 × 5 grid (legacy)**. That graph does not enable the 30-edge Garnet calibration.

* **Garnet.** The 20 ns PRX and 40 ns CZ estimates come from [Malarchick, Table 1](https://arxiv.org/html/2601.20871v3#S3.T1). [IQM, 2024, p. 5](https://arxiv.org/pdf/2408.12433#page=5) gives a typical CZ range of 20–40 ns. Each estimate applies device-wide. The other values use the December data.
* **Emerald.** [MQT Core v4.1.0](https://mqt.readthedocs.io/projects/core/v4.1.0/qdmi/sc_device.html) describes the 2026-08-02 reference. The physical map has 90 edges. The default dynamic architecture supplied operation sites. The [bundled file](https://github.com/munich-quantum-toolkit/core/blob/v4.1.0/json/sc/iqm-emerald.json) includes 81 CZ fidelity overrides. A fidelity override alone does not specify the set of executable operations. The IQM interface did not give operation durations. EasyQECC uses the **87 CZ calibration pairs** in the December export. Braket pairs 24–32, 49–50 and 50–54 have no December CZ entry relative to the 90-edge reference. An absent entry does not prove a broken coupler.
* Emerald omits gate-duration waits by default. [Vu et al., §IV.4](https://arxiv.org/html/2608.30176v1#S4.SS4) fitted a 100 ns effective two-qubit time in a Dicke-state depth series spanning 21–99 native two-qubit gates. The optional switch uses that estimate for CZ waits only. Its use for QEC is an extrapolation. The 1Q duration stays unknown. The alternative 68 ns fit with a 2.4× increase in calibrated errors is never applied. Known layer times and counts of layers with unknown durations are reported separately. No total runtime or time per acceptance is claimed for partial timing.

### Rigetti

The 108-qubit design and 107-site Braket graph have different scopes. The graph labels are 0–107 excluding 8. The Stim wire index is dense, so wire 8 represents Braket ID 9 and wire 106 represents ID 107. The table uses dense wire indices for CZ keys and records the Braket label of each site in the id field.

* The **April** model applies identical medians everywhere. Published gate errors are 0.13% isolated 1Q, 0.4% simultaneous 1Q and 0.9% CZ. The simultaneous readout error is 4.5%, T₁ is 25 µs and T₂ is 10 µs. For the conversion below the gate errors are treated as average gate infidelities.
* **December** uses location-specific rates. Only the 40/60 ns gate times are borrowed from April. At nine 1Q sites and nine CZ pairs the file reports F=0.5 with standard error 1. The converted rates are null. A circuit that needs one of these estimates stops with a location-specific message unless the optional replacement is enabled. This replaces each such use with the median of reliable December entries for the same gate class. The model lists affected Braket IDs. Timing statistics record the number of imputed uses, averaged per attempt for adaptive protocols.

## Conversion and limits

* Native basis changes use noisy 1Q gates and native CZ. S and S† are virtual Z phases. Each other 1Q Clifford counts as one pulse. Rigetti uses isolated 1Q RB for a lone pulse and simultaneous RB when another pulse shares the layer. IQM uses simultaneous 1Q RB. CZ uses the CZ-specific interleaved RB field, simultaneous for IQM. CZ is symmetric. The additional two-qubit Clifford statistic is excluded.
* We approximate each RB fidelity F by an average gate fidelity. The [average fidelity relation](https://arxiv.org/abs/quant-ph/0205035) gives the total nonidentity Pauli probability (D+1)(1−F)/D for dimension D. The factors are 3/2 for 1Q and 5/4 for CZ. The sampler and Stim export use the same location-dependent channels. UI medians summarize the converted data only.
* IQM readout uses [P(1|0)+P(0|1)]/2 for a symmetric flip. These two input fields already contain errors. The table also stores [P(0|1)−P(1|0)]/2. The separate READOUT value is excluded to avoid double counting. Rigetti uses 1−READOUT. This approximation omits state-dependent readout bias.
* T₁ and T₂ are converted from seconds to microseconds. A layer lasts for its longest known operation. Live idle wires and the remaining tails of shorter operations incur decoherence. Wires performing a gate of unknown duration receive no assumed tail. Active gate errors already include their own decoherence. No extra active decoherence, SI1000 resonator noise or controller delay is added.
* For a wait t, set γφ=max(1/T₂−1/(2T₁),0). The [Pauli twirl](https://arxiv.org/abs/1305.2021) is implemented with independent X and Y toggles each of probability (1−exp(−t/(2T₁)))/2, and a Z toggle of probability (1−exp(−tγφ))/2. This loses the directional bias of relaxation. The zero T₂ entries on Garnet QB2 and QB4 are treated as missing, with only the T₁ term. For Cepheus ID 69, T₂ exceeds 2T₁ so the pure-dephasing rate is clipped to zero. Circuit distances count supported faults in this exported representation, including only positive-rate channels.
* Per-site values are point estimates. Shot intervals quantify sampling uncertainty and do not include device drift, fitted duration uncertainty or uncertainty in the calibration itself. A zero reset rate removes reset faults from circuit distance as well as from logical-error sampling.

## Reproduction

The source repository includes scripts/import_braket_snapshots.py and scripts/test_studio_device_noise.mjs. Rebuild from the original local exports with the three device arguments. Add --check to verify the generated table without writing it. The CLI accepts the model IDs above via --model or a downloaded profile via --noise. It verifies the device graph, then rebuilds the rates from the pinned tables and the selected assumptions. The single-parameter p sweep is available only for SD6 and SI1000.
