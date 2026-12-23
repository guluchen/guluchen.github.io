// The solved placement stays unchanged. This panel always reads the
// selected physical gates from the completed memory experiment.
const el = id => document.getElementById(id);

function node(tag, text, css) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (css) out.className = css;
  return out;
}

export function roundLabels(schedule) {
  const ids = schedule.chosen.ids;
  const distinct = [...new Set(ids)];
  return ids.map(id => "ABC"[distinct.indexOf(id)]);
}

function operation(gate, circuit, rows, vertices) {
  const { check, op, kind, bit, qubits } = gate;
  const checkName = circuit.checks[check].label || `S${1 + (rows?.[check] ?? check)}`;
  const sites = qubits.map(q => vertices[q] ?? q);
  const marker = circuit.checks[check].flags.find(f => qubits.includes(f.vertex));
  const role = marker ? marker.bridge ? "bridge" : "flag" : "";
  const symbol = kind === "prepare" ? "Prep " + op : kind === "measure" ? "M" + op :
    kind === "control" ? "C" + op : "H";
  const part = node("span", undefined, "schedule-gate " + role);
  part.append(node("span", checkName), node("b", symbol), node("span", sites.join("→")));
  if (kind === "measure") {
    const output = marker ? (marker.bridge ? "B" : "F") + (marker.index + 1) : checkName;
    part.append(node("span", "↦ " + output));
    part.title = "Recorded bit " + bit;
  }
  return part;
}

function timeline(round, rows, vertices) {
  const list = node("ol", undefined, "schedule-ticks");
  list.setAttribute("aria-label", "Time steps of the selected extraction round");
  let line, tick = 0;
  for (const gate of round.gates) {
    if (gate.tick !== tick) {
      tick = gate.tick;
      const row = node("li");
      line = node("div");
      row.append(node("strong", "T" + tick), line);
      list.append(row);
    }
    line.append(operation(gate, round, rows, vertices));
  }
  return list;
}

export function showSchedule(groups, names, vertices) {
  const details = el("memoryScheduleDetails");
  const view = el("memoryScheduleView");
  details.hidden = !groups[0]?.[0].report.scheduling;
  view.replaceChildren();
  if (details.hidden) {
    details.open = false;
    return;
  }
  const reports = groups.map(g => g[0].report);
  const protocol = node("select");
  protocol.id = "scheduleProtocol";
  protocol.setAttribute("aria-label", "Schedule protocol");
  for (const report of reports) {
    const id = report.protocol.id;
    protocol.add(new Option(names[id], id));
  }
  const heading = node("div", undefined, "schedule-controls");
  const tabs = node("div", undefined, "schedule-rounds");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Extraction round");
  heading.append(protocol, tabs);
  const message = node("p");
  const ticks = node("div", undefined, "schedule-scroll");
  ticks.tabIndex = 0;
  ticks.setAttribute("aria-label", "Physical gates by time step");
  const legend = node("p", "T = time step · S = check · F = flag · B = bridge. Numbers on gates are hardware IDs. An arrow joins control and target.");
  view.append(heading, message, ticks, legend);
  function draw() {
    const group = groups[protocol.selectedIndex];
    const { scheduling: s } = group[0].report;
    const labels = roundLabels(s);
    const misses = group.map(r => {
      const audit = r.report.decoder.audit;
      return `${r.report.memory.basis} ${audit.single_failures.toLocaleString("en-US")}/${audit.single_outcomes.toLocaleString("en-US")}`;
    });
    const limited = group.some(r => r.report.decoder.audit.pair_truncated);
    message.textContent = [
      `${s.tested_triples} combinations from ${s.candidate_rounds} rounds. Matching letters repeat the same round within this protocol.`,
      `Single-fault failures · ${misses.join(" · ")}.`,
      limited ? "Pair scoring uses a subset of the most likely faults." : "",
    ].filter(Boolean).join(" ");
    tabs.replaceChildren();
    for (const [i, round] of s.rounds.entries()) {
      const btn = node("button", `R${i+1} · ${labels[i]}`, "cancel");
      btn.type = "button";
      btn.setAttribute("aria-label", `Round ${i+1}, schedule ${labels[i]}`);
      btn.addEventListener("click", () => {
        for (const b of tabs.children) b.setAttribute("aria-pressed", String(b === btn));
        ticks.replaceChildren(timeline(round, s.pcm_rows, vertices));
        ticks.scrollTop = 0;
      });
      tabs.append(btn);
    }
    tabs.firstElementChild.click();
  }
  protocol.addEventListener("change", draw);
  draw();
}
