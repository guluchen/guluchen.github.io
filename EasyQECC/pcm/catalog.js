import { extendedIndexes, matrixReader } from "../extended-pcm.js?v=range1";

const search = document.querySelector("#matrix-search");
const weight = document.querySelector("#matrix-weight");
const type = document.querySelector("#matrix-type");
const status = document.querySelector("#matrix-status");
const error = document.querySelector("#matrix-error");
const rows = document.querySelector("#matrix-rows");
const previous = document.querySelector("#matrix-previous");
const next = document.querySelector("#matrix-next");
const pageSize = 40;
let catalog = [];
let page = 0;

async function asset(path) {
  const response = await fetch(path + "?v=range1");
  if (!response.ok) throw Error("Missing catalogue data");
  return response;
}

const matrixText = matrixReader(asset);
async function downloadPacked(code, link) {
  error.hidden = true;
  link.textContent = "Loading…";
  try {
    const text = await matrixText(code);
    const url = URL.createObjectURL(new Blob([text], {type:"text/plain"}));
    const file = document.createElement("a");
    file.href = url;
    file.download = code.id + ".pcm";
    document.body.append(file);
    file.click();
    file.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch {
    error.textContent = "Could not load " + code.id + ". Try the download again.";
    error.hidden = false;
  } finally {
    link.textContent = "Download PCM";
  }
}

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
    const download = link("Download PCM", code.pack == null ?
      `matrices/${encodeURIComponent(code.id)}.pcm` : code.source);
    if (code.pack == null) download.download = `${code.id}.pcm`;
    else download.onclick = event => {
      event.preventDefault();
      if (download.textContent !== "Loading…") downloadPacked(code, download);
    };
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
    return;
  }
  try {
    const extra = (await extendedIndexes(asset, 255, 32)).flat();
    for (const code of extra) {
      const slug = encodeURIComponent(code.id);
      code.source = "https://qecchallenge.com/codes/" + slug + ".html";
      code.evidence = "QEC Challenge certificate";
      code.reference = "https://github.com/unitaryfoundation/qldpc-challenge/blob/f7e24726b77b5443f3eb35654bc438c8c2eec6e9/certs/" + slug + ".json";
    }
    for (const w of [...new Set(extra.map(code => code.weight))].sort((a, b) => a - b)) {
      weight.add(new Option(String(w), String(w)));
    }
    catalog.push(...extra);
    catalog.sort((a,b) => a.n - b.n || a.k - b.k || a.d - b.d || a.id.localeCompare(b.id));
    render();
  } catch {
    error.textContent = "Only weights 4–6 are available. Reload to retry the extended catalogue.";
    error.hidden = false;
  }
}

load();
