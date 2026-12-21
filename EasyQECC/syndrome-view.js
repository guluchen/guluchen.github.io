import { extractionCircuit, decoderRows } from "./syndrome-circuit.js?v=20261222-bridge1";
import { createBridgeView } from "./bridge-view.js?v=20261222-bridge1";

const PAGE_SIZE = 24;

export function createSyndromeView(onGateChange) {
  const el = id => document.getElementById(id);
  const panel = el("syndromeCircuit");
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
  let circuit;
  let primary;
  let selected = 0;
  let decoderPage = 0;
  let tables = new Map();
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
    const role = gate.bit < circuit.checks.length ? "syndrome" : "flag " + (gate.bit - circuit.checks.length + 1);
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
    const labels = [[check.ancilla, layout.bridge_of_stab ? "A" : `a${i + 1}`],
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

  function decoderData() {
    if (!tables.has(mode.value)) tables.set(mode.value, decoderRows(primary, mode.value));
    return tables.get(mode.value);
  }

  function renderDecoder() {
    if (!decoder.open || !primary) return;
    const faultMode = mode.value === "circuit";
    const table = decoderData();
    const description = faultMode
      ? "One Pauli fault per round. The key includes the recorded syndrome, flag bits, and a follow-up ideal syndrome. Ambiguous rows have inequivalent corrections."
      : "One data-qubit X, Y or Z error before ideal extraction.";
    const order = layout.bridge_profile ? "Primary checks only · " + primary.checks.map(c => c.label).join("  ")
      : "Syndrome bits are ordered S1, S2, …";
    el("decoderDescription").textContent = description + " " + order +
      (faultMode && layout.bridge_of_stab ? " Flags follow check order, bridges first within each check." : "");
    const headers = faultMode ? ["Syndrome", "Flags", "Ideal follow-up", "Correction"] : ["Syndrome", "Correction"];
    el("decoderHeaders").replaceChildren(...headers.map(label => {
      const cell = node("th", "", label);
      cell.scope = "col";
      return cell;
    }));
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
    const faultMode = mode.value === "circuit";
    const headers = faultMode
      ? "syndrome,flags,ideal_follow_up,correction,status"
      : "syndrome,correction,status";
    const lines = decoderData().map(row => {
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
  panel.addEventListener("keydown", event => {
    if (event.target.tagName === "SELECT" || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    select(selected + (event.key === "ArrowLeft" ? -1 : 1));
  });
  decoder.addEventListener("toggle", renderDecoder);
  mode.addEventListener("change", () => { decoderPage = 0; renderDecoder(); });
  el("decoderPrevious").addEventListener("click", () => { decoderPage--; renderDecoder(); });
  el("decoderNext").addEventListener("click", () => { decoderPage++; renderDecoder(); });
  el("decoderDownload").addEventListener("click", downloadDecoder);

  function setCircuit(view) {
    circuit = view;
    selected = 0;
    if (!circuit) return;
    checkSelect.replaceChildren(...circuit.checks.map((check, i) =>
      new Option(check.label || "S" + (i + 1), String(i))));
    renderCheck();
    updateStep();
  }

  return {
    update(newLayout, newGraph) {
      if (layout === newLayout && graph === newGraph) return;
      layout = newLayout;
      graph = newGraph;
      primary = graph ? extractionCircuit(layout) : null;
      panel.hidden = decoder.hidden = !primary;
      tables = new Map();
      decoderPage = 0;
      bridge.update(layout, graph, primary);
      setCircuit(primary);
      renderDecoder();
    },
    activeGate,
    activeCheck,
    activeLinks,
  };
}
