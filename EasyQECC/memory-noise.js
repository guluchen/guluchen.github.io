// Match the native memory defaults. One 2Q location is one gate on a pair.
export const defaults = Object.freeze({
  single_qubit: 1e-5, two_qubit: 1e-3, idle: 1e-3, reset: 1e-3, measurement: 1e-3,
});
const fields = [
  ["single_qubit", "P1", "1Q gate (p₁)", "Single-qubit gate"],
  ["two_qubit", "P2", "2Q gate (p₂)", "Two-qubit gate"],
  ["idle", "PIdle", "Idle / layer", "Idle per live qubit per layer"],
  ["reset", "PReset", "Reset", "Reset and preparation"],
  ["measurement", "PMeasure", "Readout", "Measurement including final data readout"],
];

function checked(rate, label) {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new Error(`${label} probability must be between 0 and 1.`);
  }
  return rate;
}

// Keep scalar-only inputs replayable. For a partial model, fill omitted
// probabilities from the optional uniform baseline or the operation defaults.
export function noiseOptions({ p, noise }) {
  if (p !== undefined) {
    checked(p, "Uniform");
    if (noise === undefined) return { p };
  }
  if (noise !== undefined && (!noise || typeof noise !== "object" || Array.isArray(noise) ||
      Object.keys(noise).some(key => !Object.hasOwn(defaults, key)))) {
    throw new Error("Unknown noise model. Use one probability per operation.");
  }
  const rates = {};
  for (const [key, , , label] of fields) {
    const value = noise && Object.hasOwn(noise, key) ? noise[key] : p ?? defaults[key];
    rates[key] = checked(value, label);
  }
  return { noise: rates };
}

export function matchesNoise(memory, expected) {
  if (expected.noise === undefined) return memory?.p === expected.p;
  return fields.every(([key]) => {
    const n = memory?.noise_locations?.[key];
    return memory?.noise?.[key] === expected.noise[key] && Number.isSafeInteger(n) && n >= 0;
  });
}

const el = id => document.getElementById(id);
const scalar = prefix => prefix === "memory" ? "memoryP" : "borisNoise";

function sync(prefix) {
  const uniform = el(prefix + "Uniform").checked;
  const controls = el(prefix + "NoiseControls");
  for (const input of controls.querySelectorAll("input[type=number]")) {
    input.disabled = (input.id === scalar(prefix)) !== uniform;
    input.parentElement.hidden = input.disabled;
  }
  el(prefix + "NoiseHint").hidden = uniform || controls.dataset.hasSingle === "true";
}

// Build once so a new placement or protocol retains the user's settings.
export function showNoiseControls(prefix, hasSingle) {
  const controls = el(prefix + "NoiseControls");
  controls.dataset.hasSingle = String(hasSingle);
  if (!controls.childElementCount) {
    const header = document.createElement("div");
    header.className = "noise-header";
    const heading = document.createElement("strong");
    heading.textContent = "Error probabilities";
    const label = document.createElement("label");
    const uniform = document.createElement("input");
    uniform.id = prefix + "Uniform";
    uniform.type = "checkbox";
    uniform.addEventListener("input", () => sync(prefix));
    label.append(uniform, "Uniform p");
    header.append(heading, label);
    controls.append(header);
    const add = (id, name, full, rate, span) => {
      const label = document.createElement("label");
      label.textContent = name;
      label.className = span;
      const input = document.createElement("input");
      Object.assign(input, { id, type: "number", min: "0", max: "1", step: "any",
        inputMode: "decimal", defaultValue: String(rate), required: true });
      input.setAttribute("aria-label", full + " error probability");
      label.append(input);
      controls.append(label);
    };
    for (const [key, suffix, short, full] of fields) {
      add(prefix + suffix, short, full, defaults[key], key === "single_qubit" || key === "two_qubit" ? "gate-rate" : "other-rate");
    }
    add(scalar(prefix), "All operations (p)", "Uniform", defaults.two_qubit, "all-rate");
    const hint = document.createElement("span");
    hint.id = prefix + "NoiseHint";
    hint.className = "noise-hint";
    hint.textContent = "No standalone 1Q gates here. Changing p₁ has no effect.";
    controls.append(hint);
  }
  sync(prefix);
}

export function resetNoiseControls(prefix) {
  el(prefix + "Uniform").checked = false;
  for (const input of el(prefix + "NoiseControls").querySelectorAll("input[type=number]")) {
    input.value = input.defaultValue;
  }
  sync(prefix);
}

export function readNoiseControls(prefix) {
  if (el(prefix + "Uniform").checked) return noiseOptions({ p: el(scalar(prefix)).valueAsNumber });
  const noise = {};
  for (const [key, suffix] of fields) noise[key] = el(prefix + suffix).valueAsNumber;
  return noiseOptions({ noise });
}
