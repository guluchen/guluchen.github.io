// The sector lookup here uses flag bits and the opposite CSS syndrome.
// It is separate from the Basic decoder's single-fault diagnostic table.
import { matchesNoise, readNoiseControls, showNoiseControls } from "./memory-noise.js?v=20261223-placement1";

const el = id => document.getElementById(id);
const bits = (raised, n) => Array.from({ length: n }, (_, i) => raised.includes(i) ? "1" : "0").join("");
const paulis = (kind, qs) => qs.map(q => kind + (q + 1)).join(" ") || "I";

function row(cells) {
  const tr = document.createElement("tr");
  for (const text of cells) {
    const td = document.createElement("td");
    td.textContent = text;
    tr.append(td);
  }
  return tr;
}

function save(name, text, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

function table(sector) {
  const ids = new Map(sector.flags.map((f, k) => [f.join(), k]));
  return [...sector.flag_table, ...sector.unflagged_table].map(entry => ({
    syndrome: bits(entry.syndrome, sector.syndrome_rows.length),
    flags: bits((entry.flags || []).map(f => ids.get(f.join())), sector.flags.length),
    correction: paulis(sector.sector, entry.correction),
    count: entry.sources.length,
  }));
}

function parseOrders(text, orders) {
  const raw = JSON.parse(text);
  for (const kind of ["X", "Z"]) {
    const rows = raw[kind];
    if (!Array.isArray(rows) || rows.length !== orders[kind].length) {
      throw new Error(`Expected ${orders[kind].length} ${kind} rows.`);
    }
    const sorted = r => [...r].sort((a,b) => a - b).join();
    rows.forEach((r,i) => {
      if (!Array.isArray(r) || !r.every(Number.isInteger) ||
          sorted(r.filter(q => q !== -1)) !== sorted(orders[kind][i])) {
        throw new Error(`${kind}${i+1} must list each original data column once.`);
      }
    });
  }
  return { X: raw.X, Z: raw.Z };
}

export function showBoris({ report, replay, run }, { graph, signal, rebuild }) {
  const panel = el("borisPanel");
  const decoder = el("borisDecoder");
  const axis = el("borisSector");
  const output = el("borisResult");
  const on = (id, event, fn) => el(id).addEventListener(event, fn, { signal });
  const click = (id, fn) => on(id, "click", fn);
  const mapping = report.mapping;
  let decoding;
  panel.hidden = decoder.hidden = false;
  signal.addEventListener("abort", () => {
    decoding?.abort();
    panel.hidden = decoder.hidden = true;
    decoder.open = false;
    el("borisTable").replaceChildren();
  }, { once: true });

  el("borisStats").replaceChildren(...["X", "Z"].map(kind => {
    const s = report.sectors[kind];
    const counts = Object.values(s.verification.counts);
    const total = counts.reduce((n, c) => n + c.events, 0);
    const ok = total - s.verification.failures.length;
    const tr = row([kind, s.d_code, s.d_ext, s.d_fext, s.flags.length, `${ok} / ${total}`]);
    tr.classList.toggle("warning", !s.verification.ok);
    return tr;
  }));
  const message = el("borisMapping");
  const flags = report.flags.X.length + report.flags.Z.length;
  const sites = new Set(mapping.flags_of_stab?.flat()).size;
  const batches = ["X", "Z"].map(k => report.circuit[k].batches?.length ?? 1);
  const sharing = flags > sites ? ` on ${sites} physical site${sites === 1 ? "" : "s"}` : "";
  const timing = batches.some(n => n > 1) ? ` · X/Z batches ${batches.join("/")}` : "";
  const mapped = mapping.ok
    ? `Mapped to ${new Set(mapping.wires).size} qubits · ${flags} interval flag${flags === 1 ? "" : "s"}${sharing}${timing}`
    : `Parallel schedule unavailable · ${mapping.reason}`;
  const verified = report.verified ? "" : "FT target missed · ";
  const best = report.fallback?.max_d_ext;
  const recovery = best ? ` · Best d_ext (X/Z) ${best.X}/${best.Z} on this placement` : "";
  message.textContent = verified + mapped + recovery;
  message.title = report.fallback?.reason ?? "";
  message.classList.toggle("warning", !report.verified || !mapping.ok);
  el("borisOpen").textContent = report.verified ? "Open decoder" : "Inspect faults";
  click("borisOpen", () => {
    decoder.open = true;
    decoder.scrollIntoView({ block: "start" });
  });
  click("borisDownload", () => {
    const data = { ...report, graph: graph.id, vertex_ids: graph.vertices, request: replay };
    save("easyqecc-boris.json", JSON.stringify(data, null, 2), "application/json");
  });

  const editor = el("borisOrderPanel");
  editor.hidden = true;
  el("borisEdit").setAttribute("aria-expanded", "false");
  el("borisOrderError").textContent = "";
  el("borisOrders").value = JSON.stringify(report.orders);
  click("borisEdit", () => {
    editor.hidden = !editor.hidden;
    el("borisEdit").setAttribute("aria-expanded", String(!editor.hidden));
  });
  click("borisApply", () => {
    try {
      rebuild(parseOrders(el("borisOrders").value, report.orders));
    } catch (error) {
      el("borisOrderError").textContent = error.message;
    }
  });
  click("borisReset", () => rebuild());

  function changed() {
    decoding?.abort();
    decoding = null;
    output.textContent = "";
    output.classList.remove("warning");
    el("borisDecode").disabled = !report.verified;
  }
  function sample() {
    stopExperiment();
    const s = report.sectors[axis.value];
    const entries = table(s);
    const e = entries.find(x => x.flags.includes("1") && x.syndrome.includes("1")) ||
      entries.find(x => x.syndrome.includes("1"));
    const first = e?.syndrome || "0".repeat(s.syndrome_rows.length);
    const empty = "0".repeat(s.flags.length);
    const withFlag = [first, e?.flags].filter(Boolean).join(" ");
    const clean = [first, empty].filter(Boolean).join(" ");
    el("borisRounds").value = [withFlag, clean, clean].join("\n");
    el("borisFinal").value = "";
    el("borisAgree").value = "2";
    changed();
  }
  function renderSector() {
    const kind = axis.value;
    const s = report.sectors[kind];
    const pairs = s.verification.pairs;
    const fields = s.syndrome_rows.map(i => "S" + (i + 1)).join(" ");
    const flags = s.flags.map((_, i) => `F${kind}${i+1}`).join(" ") || "none";
    el("borisChecks").textContent = `Syndrome · ${fields}. Flags · ${flags}. Enter raw measurements in this order.`;
    const promise = s.d_code === 4 ? "Detect unmatched patterns." :
      "Pairs are diagnostic at d = 3. A missing entry uses minimum weight.";
    el("borisFaults").textContent = `${pairs.pairs.toLocaleString("en-US")} fault pairs · ${pairs.corrected} corrected · ${pairs.detected} detected · ${pairs.logical} logical. ${promise}`;
    el("borisFaults").classList.toggle("warning", !s.verification.ok);
    const entries = table(s);
    el("borisTableTitle").textContent = `Lookup table · ${entries.length} entries`;
    el("borisTable").replaceChildren(...entries.map(e => row([e.flags || "—", e.syndrome, e.correction, e.count])));
    sample();
  }
  axis.value = report.flags.Z.length > report.flags.X.length ? "Z" : "X";
  on("borisSector", "change", renderSector);
  click("borisSample", sample);
  for (const id of ["borisRounds", "borisAgree", "borisFinal"]) on(id, "input", changed);
  click("borisDecode", async () => {
    decoding?.abort();
    const task = decoding = new AbortController();
    el("borisDecode").disabled = true;
    output.textContent = "Decoding…";
    output.classList.remove("warning");
    try {
      const rounds = el("borisRounds").value.trim().split(/\n+/).filter(s => s.trim()).map((line, i) => {
        const [syndrome, flags = "", extra] = line.trim().split(/\s+/);
        if (extra) throw new Error(`Round ${i+1} has too many fields.`);
        return { syndrome, flags };
      });
      const query = { sector: axis.value, agree: Number(el("borisAgree").value), rounds,
        final_syndrome: el("borisFinal").value.trim() || null };
      if (!Number.isSafeInteger(query.agree) || query.agree < 1) throw new Error("Enter a positive agreement count.");
      const { readouts: [answer] } = await run({ readouts: [query] }, task.signal);
      if (task.signal.aborted) return;
      const prefix = answer.rejected ? "Rejected" : answer.declined ? "Detected · hold frame" : "Frame update";
      output.textContent = `${prefix} · ${paulis(answer.sector, answer.correction)} · ${answer.final}`;
      output.classList.toggle("warning", answer.declined);
    } catch (error) {
      if (task.signal.aborted) return;
      output.classList.add("warning");
      output.textContent = error.message;
    } finally {
      if (decoding === task) {
        decoding = null;
        el("borisDecode").disabled = !report.verified;
      }
    }
  });
  showNoiseControls("boris", false);
  const status = el("borisStimStatus");
  const finalMode = el("borisFinalMode");
  function describeFinalMode() {
    el("borisFinalHint").textContent = finalMode.value === "decode"
      ? "Use the final data measurement to correct remaining errors. This ends the memory experiment without adding a check round."
      : "Use only the noisy checks. Shots with a nonzero residual syndrome remain undecided.";
  }
  describeFinalMode();
  on("borisFinalMode", "change", describeFinalMode);
  let experiment;
  function stopExperiment() {
    experiment?.abort();
    el("borisRun").disabled = el("borisStim").disabled = false;
    el("borisStop").hidden = true;
    status.textContent = "";
    el("borisOutcomes").hidden = true;
  }
  stopExperiment();
  signal.addEventListener("abort", stopExperiment, { once: true });
  for (const id of ["borisSector", "borisStimRounds", "borisNoiseControls", "borisShots", "borisFinalMode", "borisAgree"]) {
    on(id, "input", stopExperiment);
  }
  click("borisStop", () => {
    stopExperiment();
    status.textContent = "Stopped.";
  });
  async function memoryExperiment(sample) {
    stopExperiment();
    const rounds = el("borisStimRounds").valueAsNumber;
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 1000) {
      status.textContent = "Enter 1–1000 rounds.";
      return;
    }
    const basis = axis.value === "X" ? "Z" : "X";
    let memory;
    try {
      memory = { basis, rounds, ...readNoiseControls("boris") };
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    if (sample) {
      const shots = el("borisShots").valueAsNumber;
      const agree = el("borisAgree").valueAsNumber;
      if (![shots,agree].every(v => Number.isSafeInteger(v) && v > 0 && v < 2 ** 32)) {
        status.textContent = "Shots and matching rounds must be positive integers.";
        return;
      }
      memory.sample = { shots, agree, final: finalMode.value, seed: 0 };
    }
    experiment = new AbortController();
    const task = experiment.signal;
    el("borisRun").disabled = el("borisStim").disabled = true;
    el("borisStop").hidden = false;
    status.textContent = sample ? "Sampling…" : "Building…";
    try {
      const result = (await run({ memory }, task)).memory;
      if (task.aborted) return;
      if (!matchesNoise(result, memory)) throw new Error("Noise model mismatch. Reload the site and try again.");
      if (sample) {
        const counts = result.sample;
        const step = counts.final === "decode" ? "Data readout" : "Noisy checks";
        const ler = 100 * counts.logical / counts.shots;
        status.textContent = `${basis} memory · ${counts.shots.toLocaleString("en-US")} shots · ${step} · LER ${ler.toFixed(3)}%`;
        const showUndecided = counts.final === "check" || counts.undecided !== 0;
        el("borisUndecided").hidden = !showUndecided;
        const outcomes = [counts.pass, counts.logical];
        if (showUndecided) outcomes.push(counts.undecided);
        outcomes.push(counts.rejected);
        el("borisCounts").replaceChildren(row(outcomes.map(n => n.toLocaleString("en-US"))));
        el("borisOutcomes").hidden = false;
      } else {
        save(`boris-${basis}-${rounds}.stim`, result.stim, "text/plain");
        status.textContent = `${basis} memory · ${rounds} rounds`;
      }
    } catch (error) {
      if (!task.aborted) status.textContent = error.message;
    } finally {
      if (!task.aborted) {
        el("borisRun").disabled = el("borisStim").disabled = false;
        el("borisStop").hidden = true;
      }
    }
  }
  click("borisStim", () => memoryExperiment(false));
  click("borisRun", () => memoryExperiment(true));
  renderSector();
}
