import { basicId, borisId, compareMemory, resources, wilson } from "./memory-experiment.js?v=20261223-placement1";
import { supportsBoris } from "./boris-protocol.js?v=20261223-placement1";
import { extractionCircuit, readoutsPerRound } from "./basic-circuit.js?v=20261223-placement1";
import { readNoiseControls, showNoiseControls } from "./memory-noise.js?v=20261223-placement1";
import { roundLabels, showSchedule } from "./memory-schedule.js?v=20261223-placement1";
import { allocationControls, showAllocation } from "./memory-allocation.js?v=20261223-placement1";

const el = id => document.getElementById(id);
const names = { [basicId]: "Basic", [borisId]: "Boris FT" };
const count = n => n.toLocaleString("en-US");
const pct = ratio => {
  const digits = ratio && ratio < 0.00001 ? (100 * ratio).toPrecision(3) : (100 * ratio).toFixed(3);
  return digits + "%";
};

function download(name, text, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function line(title, values, header = false) {
  const row = document.createElement("tr");
  const key = element("th", title);
  key.scope = header ? "col" : "row";
  row.append(key);
  for (const value of values) {
    const cell = element(header ? "th" : "td", value);
    if (header) cell.scope = "col";
    row.append(cell);
  }
  return row;
}

// A placement may have unsent edits. Never run its previous circuit just
// because the user opened the link while editing the next set of inputs.
export function syncMemoryAction() {
  const waiting = el("memoryRun").disabled;
  const saved = !el("memoryResults").hidden;
  el("memoryJump").textContent = !el("memoryStale").hidden ? "Last run LER" :
    waiting || saved ? "View LER" : "Run LER";
}

function render(experiment, paired, bridgeEnabled, vertices, coords) {
  const { runs, unavailable } = experiment;
  const warnings = Object.entries(unavailable)
    .filter(([id]) => paired || id !== borisId)
    .map(([id, reason]) => `${names[id]} unavailable. ${reason}`);
  const groups = [basicId, borisId].map(id => runs.filter(r => r.report.protocol.id === id))
    .filter(group => group.length);
  const selected = runs.find(r => r.report.protocol.id === borisId)?.report;
  const scheduled = runs.some(r => r.report.scheduling);
  for (const group of groups) {
    const { protocol, scheduling } = group[0].report;
    if (scheduling && !scheduling.single_fault_ok) {
      warnings.push(`${names[protocol.id]} has single-fault failures. See round schedules for counts.`);
    }
  }
  if (selected?.interval_verified === false && !selected.fallback) {
    warnings.push("Boris interval verification failed. Treat these rates as diagnostic.");
  }
  if (selected?.fallback && !selected.verified) {
    warnings.push("† Boris misses the FT target. Rates below use the physically available circuit.");
  }
  el("memoryStatus").textContent = warnings.join(" ") || (groups.length === 1 && !paired ?
    "Basic LER complete · X and Z memory" : "");
  el("memoryStatus").classList.toggle("done", !warnings.length && groups.length === 1 && !paired);
  el("memoryStatus").classList.toggle("warning", warnings.length > 0);
  showSchedule(groups, names, vertices);
  showAllocation(groups, names, vertices, download, coords);
  if (!groups.length) return;
  const reports = groups.map(g => g[0].report);
  const basic = reports.find(r => r.protocol.id === basicId);
  el("memoryHead").replaceChildren(line("Memory", reports.map(r =>
    r.protocol.id === borisId && !r.verified ? "Boris†" : names[r.protocol.id]), true));
  const body = el("memoryRows");
  const counts = el("memoryCounts");
  const sites = el("memorySites");
  sites.hidden = !reports.every(r => r.memory.noise_locations);
  sites.replaceChildren();
  if (!sites.hidden) {
    sites.append(line("Per shot", reports.map(r => names[r.protocol.id]), true));
    for (const [key, label] of [["single_qubit", "1Q gates"], ["two_qubit", "2Q gates"],
      ["idle", "Idle qubit-layers"], ["reset", "Resets"], ["measurement", "Measurements"]]) {
      sites.append(line(label, reports.map(r => count(r.memory.noise_locations[key]))));
    }
  }
  body.replaceChildren();
  counts.replaceChildren();
  for (const basis of ["X", "Z"]) {
    const rates = [];
    for (const g of groups) {
      const { report } = g.find(r => r.report.memory.basis === basis);
      const { sample, stim } = report.memory;
      const { pass, logical, rejected, shots } = sample;
      const rate = pct(logical / shots);
      rates.push(rate);
      const [lo, hi] = wilson(logical, shots).map(pct);
      const title = `${names[report.protocol.id]} · ${basis}`;
      const detail = element("div", "");
      const save = element("button", "Stim ↓");
      save.type = "button";
      save.className = "cancel";
      save.setAttribute("aria-label", `Download ${title} memory Stim circuit`);
      save.addEventListener("click", () => download(`${report.protocol.id}-${basis}-3.stim`, stim, "text/plain"));
      detail.append(element("strong", title), save,
        element("span", `${count(logical)} logical · ${count(pass)} pass · ${count(rejected)} rejected`),
        element("span", `95% Wilson interval ${lo} – ${hi}`));
      if (scheduled) {
        detail.append(element("span", `${count(sample.extended_lookups)} extended lookups · ${count(sample.identity_fallbacks)} identity fallbacks`));
      }
      counts.append(detail);
    }
    body.append(line(`${basis} LER`, rates));
  }
  const used = groups.map(([{report, request}]) => resources(report, request));
  const allocated = reports.every(r => r.allocation);
  const moved = reports.every(r => r.allocation?.placement);
  const routed = allocated || bridgeEnabled || used.some(r => r.bridgeBits);
  if (scheduled) {
    body.append(line("Round order", reports.map(r => roundLabels(r.scheduling).join(" → "))),
      line("Selected", reports.map(r => r.scheduling.selected === "repeat" ? "Repeat" : "Joint")),
      line("Single faults", reports.map(r => r.scheduling.single_fault_ok ? "Pass" : "Fails")));
  }
  if (moved) {
    const maps = reports.map(r => r.allocation.placement);
    body.append(line("Placement", maps.map(p => p.selected === 0 ? "P0 · Input" : "P" + p.selected)),
      line("Data moved", maps.map(p => p.data_moves.length)),
      line("Syndromes moved", maps.map(p => p.ancilla_moves.length)));
  }
  if (allocated) {
    body.append(line("Allocations rated", reports.map(r => r.allocation.candidates.length)));
  }
  body.append(line("Qubits", used.map(r => r.qubits)));
  if (routed) {
    const phi = reports.map(r => r.protocol.id === basicId || r.scheduling ?
      [...new Set(r.readouts_per_round.flags_per_check)].join(", ") : "By order");
    body.append(line("Extra flags/check (φ)", phi),
      line("Extra flag sites", used.map(r => r.flags)),
      line("Extra flag bits/round", used.map(r => r.flagBits)),
      line("Bridge sites", used.map(r => r.bridges)),
      line("Bridge bits/round", used.map(r => r.bridgeBits)));
  } else {
    body.append(line("Flag sites", used.map(r => r.flags)));
  }
  body.append(line("Layers/round", used.map(r => Array.isArray(r.layers) ? r.layers.join(" / ") : r.layers)));
  const { sample } = reports[0].memory;
  const note = [`LER = logical failures / ${count(sample.shots)} shots per basis, over all 3 rounds.`];
  if (routed) {
    note.push(used.some(r => r.bridgeBits)
      ? "Each bridge returns a separate bit. A site can play different roles across checks and counts once in the qubit total."
      : "All checks use direct links, so no bridge bits are measured.");
  }
  if (moved) {
    note.push("Each protocol uses one physical placement for all rounds and both bases. Compare sites in Placement, bridges & flags.");
  } else if (allocated) {
    note.push("Each protocol chooses its own allocation within the limits. See Selected bridges & flags for physical IDs.");
  }
  const boris = used.find(r => r.extra !== undefined);
  if (selected?.fallback) {
    const { X, Z } = selected.sectors;
    const label = selected.fallback.objective === "fixed-order" ? "Applied order" : "Best";
    note.push(`${label} d_ext (X/Z) ${X.d_ext}/${Z.d_ext} on this placement. The selected d_fext is ${X.d_fext}/${Z.d_fext}.`);
  }
  if (!moved && boris?.extra) note.push(`Boris uses ${boris.extra} extra flag site${boris.extra === 1 ? "" : "s"} beyond the placement reservations.`);
  else if (!moved && boris?.flags) note.push("All Boris flags fit the reserved sites.");
  if (scheduled) {
    note.push("Each protocol uses one schedule for X and Z. The search prioritizes single faults, then fault pairs. It cannot guarantee a lower LER.");
  }
  if (!scheduled && groups.length > 1) note.push("Basic runs checks in series. Boris groups compatible checks and resets shared sites between batches. Idle exposure differs.");
  if (basic && !basic.css) note.push("Mixed checks use the measured history and final readout. X and Z may probe different logical observables.");
  else if (!scheduled) note.push("CSS decoding uses two matching syndromes and a final data correction.");
  if (runs.some(r => r.report.memory.sample.rejected)) note.push("Rejected shots are included in the denominator and listed separately below.");
  el("memoryNote").textContent = note.join(" ");
  el("memoryResults").hidden = false;
}

export function showMemory(context) {
  const { signal, layout, orders } = context;
  const panel = el("memoryPanel");
  const status = el("memoryStatus");
  const form = el("memoryForm");
  const jump = el("memoryJump");
  let task;
  let result;
  let pending;
  const mode = el("memoryScheduling");
  const vertices = context.graph.vertices;
  const allocation = allocationControls(context);
  let paired;
  const bridgeEnabled = !!layout.bridge_of_stab;
  const routed = layout.bridge_of_stab?.some(r => r.members.length > 1);
  function describe() {
    allocation.sync();
    el("bridgeCounts").hidden = !bridgeEnabled || el("memoryAllocate").checked;
    paired = supportsBoris(context, mode.value);
    const searching = el("memoryRelocate").checked;
    const title = searching ? (paired ? "Compare Basic and Boris FT on the same PCM with independent placement searches" :
      "Search physical placements for Basic syndrome extraction") : paired ? "Compare Basic and Boris FT on this placement" :
      routed ? "Basic uses this placement’s bridge and flag measurements" : "Basic syndrome extraction on this placement";
    const note = layout.bridge_profile ? " Only the primary circuit is used. Adaptive probes are excluded." :
      paired && orders ? " Boris uses your applied order." : "";
    el("memoryDescription").textContent =
      title + ". Both X and Z memory use noisy preparation, gates, idle qubits and final readout." + note;
    const hint = {
      fixed: "Use the original extraction circuit and decoder for all three rounds.",
      repeat: "Choose one schedule to repeat three times. Decode the full detector history.",
      joint: "Search all three rounds together. Keep a repeated round if it scores best. Decode the full detector history.",
    }[mode.value];
    const bridge = !el("memoryAllocate").checked && routed && supportsBoris(context, "joint") ?
      mode.value === "fixed" ? " Choose Joint or Repeat to include Boris with bridges." :
        " Both protocols use the physical bridge routes." : "";
    const eligibility = !paired && mode.value !== "fixed" ?
      " Boris requires CSS checks with both sector distances 3 or 4 and a compatible layout." : "";
    el("memorySchedulingHint").textContent = hint + bridge + eligibility;
  }
  describe();
  const counts = el("bridgeCounts");
  counts.hidden = !bridgeEnabled;
  const circuit = context.primary ?? extractionCircuit(layout);
  showNoiseControls("memory", circuit?.gates.some(g => g.kind === "h") ?? false);
  if (bridgeEnabled) {
    const { flags_per_check, flag_bits, bridge_bits } = readoutsPerRound(circuit);
    const phi = [...new Set(flags_per_check)].join(", ");
    counts.textContent = `φ = ${phi} · Per round ${flag_bits.length} flag bits + ${bridge_bits.length} bridge bits`;
  }
  panel.hidden = jump.hidden = false;
  jump.addEventListener("click", () => {
    panel.open = true;
    if (!task && !result?.runs.length && el("memoryStale").hidden) el("memoryRun").click();
    panel.scrollIntoView({ block: "start" });
  }, { signal });
  function clear() {
    task?.abort();
    task = null;
    result = null;
    pending = null;
    el("memoryRun").disabled = false;
    el("memoryStop").hidden = el("memoryResults").hidden = true;
    el("memoryDetails").open = false;
    el("memoryCounts").replaceChildren();
    showSchedule([], names, vertices);
    showAllocation([], names, vertices, download);
    el("memorySites").replaceChildren();
    el("memoryRows").replaceChildren();
    el("memoryHead").replaceChildren();
    status.textContent = "";
    status.classList.remove("warning", "done");
    syncMemoryAction();
  }
  clear();
  signal.addEventListener("abort", () => {
    clear();
    panel.hidden = jump.hidden = counts.hidden = true;
    counts.textContent = "";
  }, { once: true });
  form.addEventListener("input", clear, { signal });
  mode.addEventListener("change", () => { clear(); describe(); }, { signal });
  el("borisJointLink")?.addEventListener("click", () => {
    mode.value = "joint";
    mode.dispatchEvent(new Event("change"));
    panel.open = true;
    panel.scrollIntoView({ block: "start" });
    mode.focus({ preventScroll: true });
  }, { signal });
  el("memoryStop").addEventListener("click", () => {
    if (!result?.runs.length || !pending) {
      clear();
      status.textContent = "Stopped.";
      return;
    }
    task?.abort();
    task = null;
    result.unavailable[pending] = "Stopped before both bases finished.";
    pending = null;
    el("memoryRun").disabled = false;
    el("memoryStop").hidden = true;
    render(result, paired, bridgeEnabled, vertices, context.coords);
    status.textContent = "Stopped. Kept the completed X and Z results.";
    status.classList.remove("warning");
  }, { signal });
  el("memoryExport").addEventListener("click", () => {
    if (result) download("easyqecc-memory.json", JSON.stringify(result, null, 2) + "\n", "application/json");
  }, { signal });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    clear();
    const shots = el("memoryShots").valueAsNumber;
    task = new AbortController();
    const active = task.signal;
    el("memoryRun").disabled = true;
    el("memoryStop").hidden = false;
    status.textContent = mode.value === "fixed" ? "Sampling X and Z memory…" :
      "Searching schedules and sampling X and Z memory…";
    syncMemoryAction();
    try {
      const options = { ...readNoiseControls("memory"), shots, scheduling: mode.value, allocation: allocation.read() };
      const completed = new Map();
      if (options.allocation) status.textContent = options.allocation.placement ? "Comparing placements, allocations and schedules…" : "Comparing physical allocations and schedules…";
      const output = await compareMemory(context, options, active, undefined, (partial, id) => {
        if (active.aborted) return;
        pending = id;
        result = partial;
        render(result, paired, bridgeEnabled, vertices, context.coords);
        status.textContent = `${names[partial.runs[0].report.protocol.id]} finished. Waiting for ${names[id]}… Stop to keep these results.`;
      }, (id, event) => {
        if (active.aborted || (pending && pending !== id)) return;
        completed.set(id, names[id] + " " + event.completed + "/" + event.limit);
        const progress = pending ? completed.get(pending) : [...completed.values()].join(" · ");
        status.textContent = (pending ? "One result ready. " : "") +
          "Allocations rated · " + progress + " (up to the selected limit).";
      });
      if (active.aborted) return;
      pending = null;
      result = output;
      render(output, paired, bridgeEnabled, vertices, context.coords);
    } catch (error) {
      if (active.aborted) return;
      status.textContent = error.message || String(error);
      status.classList.add("warning");
    } finally {
      if (!active.aborted) {
        el("memoryRun").disabled = false;
        el("memoryStop").hidden = true;
        task = null;
        syncMemoryAction();
      }
    }
  }, { signal });
}
