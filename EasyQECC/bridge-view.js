import { bridgeProgram, decodeBridge } from "./bridge-profile.js?v=20261223-resources1";
import { scheduledCircuit, readoutsPerRound } from "./syndrome-circuit.js?v=20261223-resources1";
import { basicSyndromeExtraction } from "./extraction-protocols.js?v=20261223-resources1";

const el = id => document.getElementById(id);
const examples = {
  zero: "00000000000000", hook: "10000000010001",
  data: "00000000010001", late: "00000000000100",
};

function short(frame, data, ids) {
  return [...frame].flatMap((p, i) => p === "I" ? [] :
    [`${p}${i + 1} (v${ids[data[i]]})`]).join(" · ") || "I";
}

function physicalCircuit(circuit, ids) {
  return circuit.gates.map(({ check, qubits, ...gate }, i) => ({
    ...gate,
    tick: gate.tick ?? i + 1,
    check: circuit.checks[check].label || "S" + (check + 1),
    qubits: qubits.map(v => ids[v]),
  }));
}

export function exportBridge(layout, graph, circuit, program, protocol = basicSyndromeExtraction) {
  const ids = graph.vertices;
  const profile = protocol.bridgeProfile?.({ layout, graph });
  const mapped = {
    schema: "EasyQECC-bridge-v1",
    protocol: { id: protocol.id, name: protocol.name },
    graph: graph.id,
    distinct_ancilla: layout.distinct_ancilla,
    data: layout.data_of_qubit.map(v => ids[v]),
    pcm: layout.h_x.map((row, i) => layout.data_of_qubit.map(v =>
      "IXZY"[Number(row[v]) + 2 * Number(layout.h_z[i][v])]).join("")),
    routes: layout.bridge_of_stab.map(({ members, edges, controls }, i) => ({
      check: "S" + (i + 1),
      readout: ids[members[0]],
      bridges: members.slice(1).map(v => ids[v]),
      flags: layout.flags_of_stab[i].map(v => ids[v]),
      tree: edges.map(e => e.map(v => ids[v])),
      controls: controls.map(v => ids[v]),
    })),
    active_couplers: (layout.active_couplers ?? []).map(e => e.map(v => ids[v])),
    bit_order: "Syndromes first, then auxiliary bits grouped by check. Bridge and flag indices start at zero within those auxiliary bits.",
    readouts_per_round: readoutsPerRound(circuit),
    checks: circuit.checks.map((c, i) => c.label || "S" + (i + 1)),
    primary: physicalCircuit(circuit, ids),
    adaptive: null,
  };
  if (profile) {
    mapped.adaptive = {
      limit: profile.limit,
      root_order: "Interleave (flag, syndrome) per primary check after Pauli frame normalization.",
      node_format: "[probe, status, count, branches or frame]. Branch by binary syndrome then flags. -1 means hold.",
      probes: Object.fromEntries(Object.entries(program.tests)
        .filter(([, t]) => t.flags <= profile.limit)
        .map(([k, t]) => [k, { pauli: t.pauli, flags: t.flags,
          gates: physicalCircuit(scheduledCircuit(layout, t.ops), ids) }])),
      policy: program.controllers[profile.limit],
    };
  }
  return mapped;
}

export function createBridgeView(showCircuit) {
  let layout;
  let graph;
  let primary;
  let protocol;
  let profile;
  let loading;
  let program;
  let replies = [];
  let pending;
  const panel = el("adaptivePanel");
  const open = el("bridgeOpenDecoder");
  open.addEventListener("click", () => {
    panel.open = true;
    panel.scrollIntoView({ block: "start" });
  });
  const result = el("adaptiveResult");
  const phase = el("circuitPhase");
  const preset = el("adaptiveExample");
  const s = el("adaptiveS");
  const f = el("adaptiveF");
  const prior = el("adaptiveFrame");
  const submit = el("adaptiveSubmit");
  const flags = el("adaptiveFlags");
  const download = el("bridgeDownload");
  const vertex = v => "v" + graph.vertices[v];

  function changePhase(label) {
    if (phase.value === label) return;
    phase.value = label;
    showCircuit(label ? scheduledCircuit(layout, program.tests[label].ops) : primary);
  }

  function render() {
    if (!program) return;
    pending = null;
    el("adaptiveReply").hidden = true;
    el("adaptiveUndo").hidden = !replies.length;
    el("adaptiveHistory").replaceChildren(...replies.map(([label, y, bits]) => {
      const item = document.createElement("li");
      item.textContent = `${label} · syndrome ${y} · flags ${bits}`;
      return item;
    }));
    result.classList.remove("warning");
    el("adaptiveRaw").textContent = "";
    try {
      const syndrome = s.value.trim();
      const bits = f.value.trim();
      if (!/^[01]{7}$/.test(syndrome) || !/^[01]{7}$/.test(bits)) {
        throw new Error("Enter seven binary digits per field. Hold the frame until both fields are complete.");
      }
      const raw = [...syndrome].map((b, i) => bits[i] + b).join("");
      el("adaptiveRaw").textContent = "Acquisition order (flag, syndrome) · " + raw;
      const answer = decodeBridge(program, profile.limit, raw, replies, prior.value.trim().toUpperCase());
      const cost = `${answer.time} layers · ${answer.twoQubit} two-qubit gates`;
      if (answer.status === "outside") {
        throw new Error("Outside the logical recovery guarantee. Hold the frame and investigate the readouts.");
      }
      pending = answer.next;
      if (pending) {
        const task = program.tests[pending];
        const probe = scheduledCircuit(layout, task.ops).checks[0];
        result.textContent = `Measure ${pending} · ${task.pauli}\nSyndrome ${vertex(probe.ancilla)} · ` +
          `flags ${probe.flags.map(f => vertex(f.vertex)).join(", ")}\n${cost} so far`;
        el("adaptiveY").value = "0";
        flags.replaceChildren(...Array.from({ length: 2 ** task.flags }, (_, i) =>
          new Option(i.toString(2).padStart(task.flags, "0"))));
        el("adaptiveReply").hidden = false;
        changePhase(pending);
      } else {
        const update = short(answer.delta, primary.data, graph.vertices);
        result.textContent = `Frame update · ${update}\nCumulative frame · ${answer.cumulative}\n${cost}`;
        changePhase("");
      }
    } catch (error) {
      result.classList.add("warning");
      result.textContent = error.message;
      changePhase("");
    }
  }

  function reset() {
    replies = [];
    if (preset.value in examples) {
      const raw = examples[preset.value];
      s.value = [...raw].filter((_, i) => i % 2).join("");
      f.value = [...raw].filter((_, i) => !(i % 2)).join("");
      prior.value = "IIIIIIIII";
    }
    render();
  }

  for (const field of [s, f, prior]) field.addEventListener("input", () => {
    preset.value = "custom";
    reset();
  });
  preset.addEventListener("change", reset);
  submit.addEventListener("click", () => {
    if (!pending) return;
    replies.push([pending, Number(el("adaptiveY").value), flags.value]);
    render();
  });
  el("adaptiveUndo").addEventListener("click", () => { replies.pop(); render(); });
  phase.addEventListener("change", () => {
    showCircuit(phase.value ? scheduledCircuit(layout, program.tests[phase.value].ops) : primary);
  });
  download.addEventListener("click", () => {
    const payload = exportBridge(layout, graph, primary, program, protocol);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    link.download = "easyqecc-bridge.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  });

  const retry = el("bridgeRetry");
  retry.addEventListener("click", () => view.update(layout, graph, primary, protocol));
  const view = {
    async update(newLayout, newGraph, circuit, method) {
      // Protocol changes can reuse the same placement while an earlier
      // decoder is still loading. Only the current circuit may attach it.
      loading?.abort();
      loading = null;
      retry.hidden = true;
      panel.open = false;
      layout = newLayout;
      graph = newGraph;
      primary = circuit;
      protocol = method;
      profile = primary && protocol.bridgeProfile?.({ layout, graph });
      program = null;
      pending = null;
      replies = [];
      open.hidden = panel.hidden = phase.hidden = true;
      phase.replaceChildren();
      el("bridgeSummary").hidden = !primary || !layout?.bridge_of_stab;
      download.disabled = false;
      if (!profile) return;
      download.disabled = true;
      const { limit } = profile;
      const request = loading = new AbortController();
      try {
        const loaded = await bridgeProgram(request.signal);
        if (request.signal.aborted) return;
        program = loaded;
        const { maxProbes, cases } = program.controllers[limit];
        phase.replaceChildren(new Option("Primary", ""), ...Object.entries(program.tests)
          .filter(([, t]) => t.flags <= limit).map(([k]) => new Option("Probe " + k, k)));
        el("adaptiveModel").textContent = `7 primary checks · 51 layers · up to ${maxProbes} follow-ups. ` +
          `Verified on ${cases.toLocaleString("en-US")} single-fault and input cases.`;
        el("adaptiveOrder").textContent = "Bit order · " + program.checks.join("  ");
        preset.value = "zero";
        reset();
        download.disabled = open.hidden = panel.hidden = phase.hidden = false;
      } catch (error) {
        if (request.signal.aborted) return;
        retry.hidden = false;
        el("bridgeRoute").textContent = "Could not load the adaptive decoder. The primary circuit is available.";
      } finally {
        if (loading === request) loading = null;
      }
    },
    route(check) {
      if (!layout?.bridge_of_stab) return;
      let b = 0, f = 0;
      for (const flag of check.flags) flag.label = flag.bridge ? "B" + (++b) : "F" + (++f);
      const labels = ["A " + vertex(check.ancilla),
        ...check.flags.map(f => f.label + " " + vertex(f.vertex))];
      el("bridgeRoute").textContent = labels.join(" · ") +
        (profile ? " · [[9,3,3]] adaptive" : " · Serial extraction · FT unverified");
    },
    activeProfile: () => profile,
  };
  return view;
}
