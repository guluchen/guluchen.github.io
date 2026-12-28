// The downloadable archive is also the single source of every browser input.
// Prefer one HTTP range per case. Static hosts may return the whole ZIP.
let fullZip;
async function bytes(url, offset, length, total, signal) {
  if (!fullZip) {
    const response = await fetch(url, {
      signal, headers: { Range: "bytes=" + offset + "-" + (offset + length - 1) }
    });
    if (!response.ok) throw new Error("Could not fetch the benchmark input.");
    const body = await response.arrayBuffer();
    if (response.status === 206 && body.byteLength === length) return body;
    if (body.byteLength !== total) throw new Error("Incomplete benchmark archive.");
    fullZip = body;
  }
  return fullZip.slice(offset, offset + length);
}

async function inflate(body, size, checksum) {
  // ZIP entries use raw DEFLATE. Older implementations can inflate them
  // with a gzip envelope using the ZIP entry's original CRC and size.
  let parts = [body], stream;
  try { stream = new DecompressionStream("deflate-raw"); }
  catch {
    const tail = new DataView(new ArrayBuffer(8));
    tail.setUint32(0, checksum, true);
    tail.setUint32(4, size, true);
    parts = [new Uint8Array([31,139,8,0,0,0,0,0,0,3]), body, tail];
    stream = new DecompressionStream("gzip");
  }
  return new Response(new Blob(parts).stream().pipeThrough(stream)).arrayBuffer();
}

export async function readInput(db, row, signal) {
  const [offset, length, size, checksum] = db.offsets[row.id];
  const url = new URL("./quantumsmt-benchmarks.zip?v=" + db.sha256.slice(0, 12), import.meta.url);
  const data = await bytes(url, offset, length, db.bytes, signal);
  const raw = await inflate(data, size, checksum);
  if (raw.byteLength !== size) throw new Error("Unexpected input size.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
  const hash = Array.from(digest, x => x.toString(16).padStart(2, "0")).join("");
  if (hash !== row.input_sha256) throw new Error("Input checksum mismatch.");
  const input = JSON.parse(new TextDecoder().decode(raw));
  return {raw, input};
}

export function save(name, value, type = "text/plain;charset=utf-8") {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(new Blob([value], {type}));
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
