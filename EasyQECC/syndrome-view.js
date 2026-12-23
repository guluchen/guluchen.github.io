import { availableProtocols } from "./extraction-protocols.js?v=20261223-placement1";
import { createBridgeView } from "./bridge-view.js?v=20261223-placement1";
import { borisUnavailable } from "./boris-protocol.js?v=20261223-placement1";
import { readoutsPerRound } from "./syndrome-circuit.js?v=20261223-placement1";
import { showMemory } from "./memory-view.js?v=20261223-placement1";

const PAGE_SIZE = 24;

export function createSyndromeView(onGateChange, graphEl, graphCoords) {
  const el = id => document.getElementById(id);
  const panel = el("syndromeCircuit");
  const title = el("syndromeTitle");
  const protocolSelect = el("ftProtocol");
  const buildStatus = el("ftBuildStatus");
  const diagram = el("circuitDiagram");
  const checkSelect = el("circuitCheck");
  const previous = el("circuitPrevious");
  const next = el("circuitNext");
  const status = el("circuitStep");
  const decoder = el("decoderPanel");
  const mode = el("decoderMode");
  const rowsBody = el("decoderRows");
  let layout;
  let graph;
  let available = [];
  let protocol;
  const savedOrders = new Map();
  let controller;
  let overlay;
  let circuit;
  let primary;
  let selected = 0;
  let decoderPage = 0;
  const tables = new Map();
  let decoderTask;
  const bridge = createBridgeView(view => { setCircuit(view); onGateChange(); });

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function activeGate() {
    return circuit?.gates[selected] ?? null;
  }

  function activeCheck() {
    return circuit?.checks[activeGate()?.check] ?? null;
  }

  function activeLinks() {
    const links = new Set();
    const check = activeCheck();
    if (check) for (let j = check.firstGate; j < check.endGate; j++) {
      const gate = circuit.gates[j];
      if (gate.kind !== "control" || gate.check !== activeGate().check) continue;
      const [a, b] = gate.qubits;
      links.add(`${Math.min(a, b)}-${Math.max(a, b)}`);
    }
    return links;
  }

  function describe(gate) {
    const ids = gate.qubits.map(v => `v${graph.vertices[v] ?? v}`);
    if (gate.kind === "h") return `H · ${ids[0]}`;
    if (gate.kind === "control") return `C${gate.op} · ${ids[0]} → ${ids[1]}`;
    if (gate.kind === "prepare") return `Prepare ${gate.op === "X" ? "|+⟩" : "|0⟩"} · ${ids[0]}`;
    const index = gate.bit - circuit.checks.length;
    const aux = circuit.checks[gate.check].flags.find(f => f.index === index);
    const role = index < 0 ? "syndrome" : aux?.bridge ? `bridge ${aux.label}` :
      `flag ${aux?.label || index + 1}`;
    return `Measure ${gate.op} · ${ids[0]} · ${role}`;
  }

  function select(index) {
    const priorCheck = activeGate().check;
    selected = Math.min(circuit.gates.length - 1, Math.max(0, index));
    if (activeGate().check !== priorCheck) renderCheck();
    updateStep();
    onGateChange();
  }

  function renderCheck() {
    const { check: i } = activeGate();
    const check = circuit.checks[i];
    bridge.route(check);
    checkSelect.value = String(i);
    const windows = check.flags.filter(f => f.interval).map(f =>
      `${f.label} · v${graph.vertices[f.vertex]} · interval (${f.interval.join(", ")})`);
    el("borisInterval").hidden = !windows.length;
    el("borisInterval").textContent = windows.join("  ·  ");
    const labels = [[check.ancilla, (overlay ?? layout).bridge_of_stab ? "A" : `a${(check.row ?? i) + 1}`],
      ...check.flags.map(({ vertex, label }, j) => [vertex, label || `F${i + 1}.${j + 1}`]),
      ...check.support.map(({ q, vertex }) => [vertex, `q${q + 1}`])];
    const wireIndex = new Map(labels.map(([vertex], index) => [vertex, index]));
    diagram.style.setProperty("--wire-count", labels.length);
    const layer = node("div", "circuit-track");
    const legend = node("div", "circuit-labels");
    for (const [vertex, label] of labels) {
      legend.append(node("div", "circuit-wire-label", `${label} · v${graph.vertices[vertex] ?? vertex}`));
    }
    layer.append(legend);
    for (let gateIndex = check.firstGate; gateIndex < check.endGate; gateIndex++) {
      const gate = circuit.gates[gateIndex];
      if (gate.check !== i) continue;
      const column = node("button", "circuit-gate");
      column.type = "button";
      column.dataset.gateIndex = String(gateIndex);
      column.title = describe(gate);
      column.setAttribute("aria-label", column.title);
      for (let wire = 0; wire < labels.length; wire++) {
        const rail = node("span", "circuit-rail");
        rail.style.setProperty("--wire", wire);
        column.append(rail);
      }
      const [a, b] = gate.qubits.map(v => wireIndex.get(v));
      const mark = (wire, text, className = "") => {
        const part = node("span", `circuit-symbol ${className}`, text);
        part.style.setProperty("--wire", wire);
        column.append(part);
      };
      if (gate.kind === "control") {
        const connector = node("span", "circuit-connector");
        connector.style.setProperty("--wire", Math.min(a, b));
        connector.style.setProperty("--span", Math.abs(a - b));
        column.append(connector);
        mark(a, "", "circuit-control");
        mark(b, gate.op === "X" ? "⊕" : gate.op, gate.op === "X" ? "circuit-target" : "");
      } else if (gate.kind === "h") {
        mark(a, "H");
      } else {
        mark(a, gate.kind === "measure" ? `M${gate.op}` : gate.op === "X" ? "|+⟩" : "|0⟩");
      }
      column.addEventListener("click", () => select(gateIndex));
      layer.append(column);
    }
    diagram.replaceChildren(layer);
    diagram.scrollLeft = 0;
  }

  function updateStep() {
    let selectedColumn;
    for (const column of diagram.querySelectorAll(".circuit-gate")) {
      const active = Number(column.dataset.gateIndex) === selected;
      column.setAttribute("aria-pressed", String(active));
      if (active) selectedColumn = column;
    }
    const bounds = diagram.getBoundingClientRect();
    const col = selectedColumn?.getBoundingClientRect();
    if (col && (col.left < bounds.left || col.right > bounds.right)) {
      diagram.scrollLeft += col.left - bounds.left - Math.max(0, (bounds.width - col.width) / 2);
    }
    previous.disabled = selected === 0;
    next.disabled = selected === circuit.gates.length - 1;
    const gate = activeGate();
    const label = activeCheck().label || "S" + (gate.check + 1);
    const tick = gate.tick ? `Layer ${gate.tick} · ` : "";
    status.textContent = `${tick}Gate ${selected + 1} / ${circuit.gates.length} · ${label} · ${describe(gate)}`;
  }

  function stopLookup() {
    decoderTask?.abort();
    decoderTask = null;
  }

  async function renderDecoder() {
    stopLookup();
    if (!decoder.open || decoder.hidden || !primary) return;
    const key = mode.value;
    const faultMode = key === "circuit";
    const description = faultMode
      ? "One Pauli fault per round. The key includes the recorded syndrome, flag bits, and a follow-up ideal syndrome. Ambiguous rows have inequivalent corrections."
      : "One data-qubit X, Y or Z error before ideal extraction.";
    const order = primary.checks.some(c => c.label) ? "Primary checks only · " + primary.checks.map(c => c.label).join("  ")
      : "Syndrome bits are ordered S1, S2, …";
    el("decoderDescription").textContent = description + " " + order +
      (faultMode && layout.bridge_of_stab ? " Flags follow check order, bridges first within each check." : "");
    const headers = faultMode ? ["Syndrome", "Flags", "Ideal follow-up", "Correction"] : ["Syndrome", "Correction"];
    el("decoderHeaders").replaceChildren(...headers.map(label => {
      const cell = node("th", "", label);
      cell.scope = "col";
      return cell;
    }));
    const download = el("decoderDownload");
    const count = el("decoderCount");
    el("decoderRetry").hidden = true;
    if (!tables.has(key)) {
      const task = decoderTask = new AbortController();
      rowsBody.replaceChildren();
      el("decoderPrevious").disabled = el("decoderNext").disabled = download.disabled = true;
      count.textContent = "Building table… Close to stop.";
      try {
        const table = protocol.buildLookup
          ? await protocol.buildLookup(primary, key, task.signal)
          : protocol.lookup(primary, key);
        if (task.signal.aborted) return;
        tables.set(key, table);
      } catch (error) {
        if (task.signal.aborted) return;
        count.textContent = error.message || String(error);
        el("decoderRetry").hidden = false;
        return;
      } finally {
        if (decoderTask === task) decoderTask = null;
      }
    }
    const table = tables.get(key);
    download.disabled = false;
    const start = decoderPage * PAGE_SIZE;
    const shown = table.slice(start, start + PAGE_SIZE);
    rowsBody.replaceChildren(...shown.map(row => {
      const tr = node("tr");
      const cells = faultMode ? [row.syndrome, row.flags || "—", row.finalSyndrome] : [row.syndrome];
      const ambiguous = row.corrections.length > 1;
      cells.push(ambiguous ? `Ambiguous (${row.corrections.length})` : row.corrections[0]);
      for (const value of cells) tr.append(node("td", "", value));
      if (ambiguous) tr.lastChild.title = row.corrections.join(" / ");
      return tr;
    }));
    el("decoderCount").textContent = `${start + 1}–${start + shown.length} of ${table.length}`;
    el("decoderPrevious").disabled = start === 0;
    el("decoderNext").disabled = start + PAGE_SIZE >= table.length;
  }

  function downloadDecoder() {
    if (decoder.hidden || !tables.has(mode.value)) return;
    const faultMode = mode.value === "circuit";
    const headers = faultMode
      ? "syndrome,flags,ideal_follow_up,correction,status"
      : "syndrome,correction,status";
    const lines = tables.get(mode.value).map(row => {
      const key = faultMode ? [row.syndrome, row.flags, row.finalSyndrome] : [row.syndrome];
      const ambiguous = row.corrections.length > 1;
      return [...key, row.corrections.join(" / "), ambiguous ? "ambiguous" : "unique"].join(",");
    });
    const url = URL.createObjectURL(new Blob([[headers, ...lines].join("\n") + "\n"], { type: "text/csv" }));
    const link = node("a");
    link.href = url;
    link.download = `syndrome-decoder-${mode.value}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  previous.addEventListener("click", () => select(selected - 1));
  next.addEventListener("click", () => select(selected + 1));
  checkSelect.addEventListener("change", () => select(circuit.checks[Number(checkSelect.value)].firstGate));
  protocolSelect.addEventListener("change", () => {
    buildSelectedProtocol(savedOrders.get(protocolSelect.value));
    onGateChange();
  });
  panel.addEventListener("keydown", event => {
    if (!circuit || event.target.matches("select, input, textarea") || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    select(selected + (event.key === "ArrowLeft" ? -1 : 1));
  });
  decoder.addEventListener("toggle", renderDecoder);
  el("decoderRetry").addEventListener("click", renderDecoder);
  mode.addEventListener("change", () => { decoderPage = 0; renderDecoder(); });
  el("decoderPrevious").addEventListener("click", () => { decoderPage--; renderDecoder(); });
  el("decoderNext").addEventListener("click", () => { decoderPage++; renderDecoder(); });
  el("decoderDownload").addEventListener("click", downloadDecoder);

  function setCircuit(view, first = 0) {
    circuit = view;
    selected = first;
    el("gateControls").hidden = status.hidden = diagram.hidden = !circuit;
    if (!circuit) {
      diagram.replaceChildren();
      checkSelect.replaceChildren();
      status.textContent = "";
      el("borisInterval").hidden = true;
      return;
    }
    checkSelect.replaceChildren(...circuit.checks.map((check, i) =>
      new Option(check.label || "S" + (i + 1), String(i))));
    renderCheck();
    updateStep();
  }

  function describePath() {
    const note = el("protocolPath");
    const parts = [];
    const usage = el("bridgeUsage");
    usage.replaceChildren();
    usage.hidden = !primary || !!overlay || !layout?.bridge_of_stab;
    if (!usage.hidden) {
      const { flag_sites, flag_bits, flags_per_check, bridge_sites, bridge_bits } = readoutsPerRound(primary);
      const sites = n => `${n} site${n === 1 ? "" : "s"}`;
      const phi = [...new Set(flags_per_check)].join(", ");
      usage.append(
        node("span", "extra", `φ = ${phi} · ${flag_bits.length} extra flag bits/round on ${sites(flag_sites)}`),
        node("span", "routed", `${bridge_bits.length} bridge bits/round on ${sites(bridge_sites)}`),
      );
    }
    if (layout?.bridge_profile) {
      parts.push("Adaptive decoder available. Memory LER repeats only the primary circuit.");
    } else if (layout?.bridge_of_stab?.some(r => r.members.length > 1)) {
      parts.push("Basic uses the bridge gates and flag readouts for LER." +
        (borisUnavailable(layout, "joint") ? " Boris FT needs eligible CSS checks." :
          " Choose Joint or Repeat in Memory LER to include Boris FT with bridges."));
    } else if (layout && available.length === 1) {
      const reason = borisUnavailable(layout);
      parts.push(reason?.startsWith("This PCM") ? reason : `Boris FT unavailable. ${reason}`);
    } else if (layout?.bridge_of_stab) {
      parts.push("Every check is direct. Both protocols can use this placement.");
    }
    const flags = primary?.checks.flatMap(c => c.flags.filter(f => !f.bridge).map(f => f.vertex)) ?? [];
    const sites = new Set(flags).size;
    if (layout?.bridge_of_stab && !overlay && sites < flags.length) {
      parts.push("Shared flags reset between checks.");
    } else if (!overlay && sites < flags.length) {
      parts.push(`${flags.length} flag measurements use ${sites} physical site${sites === 1 ? "" : "s"} per round. Each reuse starts with a reset.`);
    }
    note.textContent = parts.join(" ");
    note.hidden = !primary || !parts.length;
  }

  function install(result) {
    primary = result?.circuit ?? null;
    overlay = result?.overlay ?? null;
    describePath();
    decoder.hidden = !primary || !protocol?.lookup;
    bridge.update(overlay ?? layout, graph, primary, protocol);
    setCircuit(primary, result?.initialGate);
    renderDecoder();
  }

  async function buildSelectedProtocol(orders) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    protocol = available.find(p => p.id === protocolSelect.value) ?? available[0];
    panel.hidden = !protocol;
    buildStatus.hidden = true;
    buildStatus.classList.remove("warning");
    stopLookup();
    decoder.open = false;
    tables.clear();
    decoderPage = 0;
    rowsBody.replaceChildren();
    if (!protocol) { install(null); return; }
    title.textContent = protocolSelect.hidden ? protocol.name : "Extraction protocol";
    const context = { layout, graph, graphEl: () => graphEl(graph), signal, orders, rebuild: buildSelectedProtocol };
    try {
      let result = protocol.build(context);
      const asyncBuild = result instanceof Promise;
      if (asyncBuild) {
        install(null);
        buildStatus.textContent = `Building ${protocol.name} and checking faults…`;
        const stop = node("button", "cancel", "Stop and use Basic");
        stop.type = "button";
        stop.id = "stopProtocol";
        stop.addEventListener("click", () => {
          protocolSelect.value = available[0].id;
          protocolSelect.dispatchEvent(new Event("change"));
        }, { signal });
        buildStatus.append(" ", stop);
        buildStatus.hidden = false;
        result = await result;
        if (signal.aborted) return;
      }
      buildStatus.hidden = true;
      install(result);
      protocol.show?.(result, context);
      savedOrders.set(protocol.id, orders);
      if (result?.circuit || result?.report) {
        showMemory({ ...context, coords: graphCoords?.(graph), primary: overlay ? null : primary,
          orders: savedOrders.get("boris-ft"), boris: result.report });
      }
      panel.hidden = !primary && !protocol.show && protocolSelect.hidden;
      if (asyncBuild) onGateChange();
    } catch (error) {
      if (signal.aborted) return;
      install(null);
      buildStatus.textContent = error.message || String(error);
      const retry = node("button", "cancel", orders ? "Use ascending order" : "Retry");
      retry.type = "button";
      retry.addEventListener("click", () => buildSelectedProtocol(), { signal });
      buildStatus.append(" ", retry);
      buildStatus.classList.add("warning");
      buildStatus.hidden = false;
      onGateChange();
    }
  }

  return {
    update(newLayout, newGraph) {
      if (layout === newLayout && graph === newGraph) return;
      layout = newLayout;
      graph = newGraph;
      savedOrders.clear();
      available = availableProtocols(layout, graph);
      protocolSelect.hidden = available.length < 2;
      protocolSelect.replaceChildren(...available.map(p => new Option(p.name, p.id)));
      if (!available.length) {
        controller?.abort();
        stopLookup();
        tables.clear();
        decoder.open = false;
        panel.hidden = true;
        install(null);
        // Retain the selected protocol across the loading state only.
        if (graph) protocol = null;
        return;
      }
      if (available.includes(protocol)) protocolSelect.value = protocol.id;
      buildSelectedProtocol();
    },
    selectProtocol(id) {
      if (!available.some(p => p.id === id)) return;
      protocolSelect.value = id;
      protocolSelect.dispatchEvent(new Event("change"));
    },
    activeLayout: () => overlay ?? layout,
    flagLabel(v) {
      const active = activeCheck()?.flags.find(f => f.vertex === v);
      if (active) return active.label || `F${activeGate().check + 1}`;
      const rows = (overlay ?? layout)?.flags_of_stab ?? [];
      if (rows.filter(row => row.includes(v)).length > 1) return "F×";
      return overlay && primary?.checks.flatMap(c => c.flags).find(f => f.vertex === v)?.label;
    },
    activeGate,
    activeCheck,
    activeLinks,
    activeProfile: bridge.activeProfile,
  };
}
