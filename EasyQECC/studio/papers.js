// Distinguish research methods, software and independent implementations.
// Keys used by exported extraction plans remain stable across versions.
const arxiv=id=>"https://arxiv.org/abs/"+id;
export const papers = {
  tree: {
    name:"Bridge",author:"Keyi Yin et al.",role:"Adapted method",
    title:"QECC-Synth: A Layout Synthesizer for Quantum Error Correction Codes on Sparse Hardware Architectures",
    url:arxiv("2308.06428"),
    use:"Figures 3–4 motivate connected ancilla groups. EasyQECC chooses their sites and assigns the data contacts for each check.",
  },
  tangled: {
    name:"Tangled",author:"G. P. Gehér, O. Crawford & E. T. Campbell",role:"Adapted method",
    title:"Tangling schedules eases hardware connectivity requirements for quantum error correction",
    url:arxiv("2307.10147"),
    use:"Two ancillas share two data sites. Extraction interleaves their gates, combines the two readings and tracks the Pauli correction from Fig. 7.",
  },
  bridge: {
    name:"Adaptive Flag-Bridge",author:"Lingling Lao & Carmen G. Almudever",role:"Adapted method",
    title:"Fault-tolerant quantum error correction on near-term quantum processors using flag and bridge qubits",
    url:arxiv("1909.07628"),
    use:"Appendix A guides the conditional second sweep and the syndrome-and-flag lookup table. EasyQECC builds that table and adds optional input verification and correction of final data readout errors.",
  },
  boris: {
    name:"Boris FT",author:"Boris · flag-lookup",role:"Software",
    title:"Basic syndrome extraction and Boris FT for EasyQECC",
    url:"https://github.com/guluchen/guluchen.github.io/tree/main/scripts/boris",
    use:"EasyQECC ports the Python flag-lookup protocol to Rust and adds placement constraints, flag budgets and scheduling.",
  },
  extended: {
    name:"Residual errors and d-extend",author:"A. Strikis, D. E. Browne & M. E. Beverland",role:"Definitions",
    title:"High-performance syndrome extraction circuits for quantum codes",
    url:arxiv("2603.05481"),
    use:"The original flag-lookup project credits this work for its residual-error and extended-code definitions.",
  },
  alpha: {
    name:"Syndrome scheduling",author:"Yuhao Liu et al.",role:"Inspiration",
    title:"AlphaSyndrome: Tackling the Syndrome Measurement Circuit Scheduling Problem for QEC Codes",
    url:arxiv("2601.12509"),
    use:"Motivates optimizing gate order. Joint multi-round uses EasyQECC’s own search across three rounds.",
  },
  stabilizer: {
    name:"Logical inputs",author:"Daniel Gottesman",role:"Background",
    title:"Stabilizer Codes and Quantum Error Correction",
    url:arxiv("quant-ph/9705052"),
    use:"A code state has eigenvalue +1 for every stabilizer. EasyQECC also checks the logical observables that specify the requested memory state.",
  },
  bpFirst: {
    name:"BP and ordered statistics",author:"Pavel Panteleev & Gleb Kalachev",role:"Method",
    title:"Degenerate Quantum LDPC Codes With Good Finite Length Performance",
    url:arxiv("1904.02703"),
    use:"Combines belief propagation with ordered statistics decoding for quantum LDPC codes.",
  },
  bp: {
    name:"OSD-0",author:"Joschka Roffe et al.",role:"Adapted method",
    title:"Decoding Across the Quantum LDPC Code Landscape",url:arxiv("2005.07016"),
    use:"EasyQECC applies order-zero elimination to detector events, using either channel probabilities or belief-propagation estimates.",
  },
  sd6: {
    name:"SD6 and SI1000",author:"C. Gidney, M. Newman, A. Fowler & M. Broughton",role:"Noise models",
    title:"A Fault-Tolerant Honeycomb Memory",url:arxiv("2108.10457"),
    use:"Tables 1–2 specify the native gates and noise channels. EasyQECC uses those presets with the selected circuit.",
  },
  idle: {
    name:"Custom idle noise",author:"Anbang Wu et al.",role:"Approximation",
    title:"A Synthesis Framework for Stitching Surface Code with Superconducting Quantum Devices",
    url:"https://doi.org/10.1145/3470496.3527381",
    use:"The automatic idle setting uses the single-time-constant approximation in §5.1. Durations and coherence time come from the user.",
  },
  avgFidelity: {
    name:"Gate error conversion",author:"Michael A. Nielsen",role:"Formula",
    title:"A simple formula for the average gate fidelity of a quantum dynamical operation",
    url:arxiv("quant-ph/0205035"),
    use:"EasyQECC treats the benchmark value as an average gate fidelity. The depolarizing approximation gives total Pauli error (D+1)(1−F)/D for dimension D.",
  },
  idleTwirl: {
    name:"Device idle noise",author:"Michael R. Geller & Zhongyuan Zhou",role:"Approximation",
    title:"Efficient error models for fault-tolerant architectures and the Pauli twirling approximation",
    url:arxiv("1305.2021"),
    use:"Waiting qubits use a Pauli approximation to relaxation and dephasing with site-specific coherence times. This discards the preference of amplitude damping for the ground state.",
  },
  garnetTime: {
    name:"Garnet timing",author:"Rylan Malarchick",role:"Literature estimate",
    title:"End-to-End Fidelity Analysis of Quantum Circuit Optimization: From Gate-Level Transformations to Pulse-Level Control",
    url:"https://arxiv.org/html/2601.20871v3#S3.T1",
    use:"Table 1 supplies PRX 20 ns and CZ 40 ns for Garnet. IQM's 2024 report gives a typical CZ range of 20–40 ns.",
    extra:["IQM · Technology and Performance Benchmarks, p. 5","https://arxiv.org/pdf/2408.12433#page=5"],
  },
  emeraldFit: {
    name:"Emerald timing",author:"Duc-Kha Vu et al.",role:"Optional estimate",
    title:"Data and code for collision-model Dicke-state preparation: depth-fidelity frontiers, circuit costs, and superconducting-processor measurements",
    url:"https://arxiv.org/html/2608.30176v1#S4.SS4",
    use:"Section IV.4 fits 100 ns with fixed gate errors for a Dicke-state depth series. EasyQECC optionally applies this estimate to waits during CZ and excludes the alternative fit.",
  },
  iqmTopology: {
    name:"IQM hardware",author:"Munich Quantum Toolkit",role:"Historical reference",
    title:"Superconducting QDMI device · MQT Core 4.1.0",
    url:"https://mqt.readthedocs.io/projects/core/v4.1.0/qdmi/sc_device.html",
    use:"The 2 August 2026 snapshot separates static couplings, dynamic operation sites and calibration data. EasyQECC uses the December Braket CZ pairs for Emerald and Garnet.",
  },
  cc: {
    name:"Code and circuit distance",author:"Yu-Fang Chen",role:"Software",
    title:"DistQLDPC2 · Rust connected-cluster solver",
    url:"https://github.com/guluchen/DistQLDPC2/tree/1984b74e6899ef722bfc06238e66b42207507143",
    use:"The WebAssembly distance tool runs this revision. An incomplete search can leave a bound instead of an exact distance.",
    extra:["Solver and bindings source (.zip)","https://guluchen.github.io/EasyQECC/studio/cc/source-1984b74.zip"],
  },
  cadical: {
    name:"SAT solver",author:"Armin Biere et al.",role:"Software",
    title:"CaDiCaL 2.0",url:"https://doi.org/10.1007/978-3-031-65627-9_7",
    use:"CaDiCaL solves the constraints generated by EasyQECC. The browser runs it through cadical-wasm.",
    extra:["cadical-wasm","https://github.com/dgreensp/cadical-wasm"],
  },
  catalog: {
    name:"Catalogue matrices",author:"QEC Challenge contributors",role:"Dataset",
    title:"QEC Challenge",url:"https://qecchallenge.com/",
    use:"Auto PCM searches the catalogue in kd²/n order. Each matrix retains the original Pauli rows.",
  },
  stim: {
    name:"Stim",author:"Craig Gidney",role:"Circuit format",
    title:"Stim: a fast stabilizer circuit simulator",url:arxiv("2103.02202"),
    use:"Stim files describe circuits, detectors and logical observables. EasyQECC runs the browser’s error-rate simulation.",
  },
  qasm2: {
    name:"OpenQASM 2",author:"Andrew W. Cross et al.",role:"Circuit format",
    title:"Open Quantum Assembly Language",url:arxiv("1707.03429"),
    use:"Defines the syntax of OpenQASM 2 downloads.",
  },
  qasm3: {
    name:"OpenQASM 3",author:"Andrew W. Cross et al.",role:"Circuit format",
    title:"OpenQASM 3: A broader and deeper quantum assembly language",url:arxiv("2104.14722"),
    use:"Defines the syntax of OpenQASM 3 downloads, including classical control.",
  },
  quits: {
    name:"QUITS",author:"Mingyu Kang et al.",role:"Related work",
    title:"QUITS: A modular Qldpc code circUIT Simulator",
    url:"https://quantum-journal.org/papers/q-2025-12-05-1931/",
    use:"A separate framework for comparing QLDPC circuit schedules and windowed decoding. Its cardinal schedule and sliding-window decoder are useful points of comparison.",
  },
};

// Older plans record the tree compiler even for one direct ancilla. Only
// credit the bridge construction when a check actually uses a bridge.
export function extractionReferences(protocol,types) {
  if (protocol.id==="boris") return ["boris","extended"];
  return protocol.sources.filter(key=>key!=="tree" || types.includes("bridge"));
}

// Imported IDs are untrusted. Only construct links to catalogue entries.
export function catalogSource(id,attribution) {
  if(typeof id!=="string" || id.length>80 || !/^\d+-\d+-\d+[a-z]*(-[a-z0-9]+)*$/.test(id)) return;
  return {id,attribution:typeof attribution==="string"?attribution.trim().slice(0,250):""};
}

export function sourceInfo(key,source) {
  const paper=papers[key];
  if(key!=="catalog" || !source) return paper;
  return {...paper,name:"Matrix "+source.id,author:source.attribution || paper.author,
    title:"QEC Challenge · "+source.id,url:paper.url+"codes/"+source.id+".html",
    use:"This placement uses the original Pauli rows from the linked catalogue entry."};
}
