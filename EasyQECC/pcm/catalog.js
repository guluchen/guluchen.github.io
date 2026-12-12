"use strict";

const search = document.querySelector("#matrix-search");
const weight = document.querySelector("#matrix-weight");
const type = document.querySelector("#matrix-type");
const status = document.querySelector("#matrix-status");
const rows = document.querySelector("#matrix-rows");
const previous = document.querySelector("#matrix-previous");
const next = document.querySelector("#matrix-next");
const pageSize = 40;
let catalog = [];
let page = 0;

function addCell(row, value) {
  const cell = row.insertCell();
  if (typeof value === "string") cell.textContent = value;
  else cell.append(value);
}

function link(text, href) {
  const node = document.createElement("a");
  node.href = href;
  node.textContent = text;
  return node;
}

function render() {
  const query = search.value.toLowerCase().replace(/[\s\[\]]/g, "");
  const matches = catalog.filter((code) => {
    const parameters = `${code.n},${code.k},${code.d}`;
    return (!weight.value || Number(weight.value) === code.weight)
      && (!type.value || type.value === code.type)
      && (code.id.toLowerCase().includes(query) || parameters.includes(query));
  });

  const start = page * pageSize;
  const shown = matches.slice(start, start + pageSize);
  rows.replaceChildren();
  for (const code of shown) {
    const row = rows.insertRow();
    addCell(row, link(code.id, code.source));
    addCell(row, `[[${code.n},${code.k},${code.d}]]`);
    addCell(row, String(code.weight));
    addCell(row, code.type === "CSS" ? "CSS" : "General stabilizer");
    addCell(row, code.reference ? link(code.evidence, code.reference) : code.evidence);
    const download = link("Download PCM", `matrices/${encodeURIComponent(code.id)}.pcm`);
    download.download = `${code.id}.pcm`;
    download.setAttribute("aria-label", `Download ${code.id} PCM`);
    addCell(row, download);
  }
  status.textContent = matches.length
    ? `Showing ${start + 1}–${start + shown.length} of ${matches.length.toLocaleString("en")} matrices`
    : "No matrices match these filters.";
  previous.disabled = page === 0;
  next.disabled = start + shown.length >= matches.length;
}

function resetPage() {
  page = 0;
  render();
}

async function load() {
  try {
    const response = await fetch("catalog.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    catalog = await response.json();
    search.addEventListener("input", resetPage);
    weight.addEventListener("change", resetPage);
    type.addEventListener("change", resetPage);
    previous.addEventListener("click", () => { page -= 1; render(); });
    next.addEventListener("click", () => { page += 1; render(); });
    render();
  } catch {
    status.textContent = "The PCM catalog could not load. Reload this page or open the catalog JSON below.";
  }
}

load();
