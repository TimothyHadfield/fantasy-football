// A small zip writer and reader, for "Save whole season" (js/season-save.js).
//
// An ordinary zip (deflate, no encryption, under 4 GB), so Windows opens it by
// itself. Each file is compressed as it is added and only the compressed bytes
// are kept: a season is a few hundred megabytes of JSON, and holding it whole
// is what would run a browser tab out of memory.
//
// Pure: no DOM, no network. CompressionStream is the browser's own (Chrome 103,
// Safari 16.4, node 22); there is no library here on purpose.

const enc = new TextEncoder();
const dec = new TextDecoder();

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** SHA-256 of some bytes, as 64 hex digits. */
export async function sha256(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const through = (blob, stream) => new Response(blob.stream().pipeThrough(stream));

/**
 * One text, compressed and ready to go into a zip.
 * @returns {Promise<{name:string, crc:number, size:number, packed:Blob, sha256:string}>}
 */
export async function pack(name, text) {
  const raw = enc.encode(text);
  const crc = crc32(raw);
  const hash = await sha256(raw);
  const packed = await through(new Blob([raw]), new CompressionStream('deflate-raw')).blob();
  return { name, crc, size: raw.length, packed, sha256: hash };
}

/** DOS date and time, local, as the zip format stores them. */
function dosTime(at) {
  const d = new Date(at);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Packed files (see `pack`) -> one zip, as a Blob. */
export function zipOf(files, at = Date.now()) {
  const { time, date } = dosTime(at);
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    // The fields the local header and the central directory have in common.
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true);            // version needed
    common.setUint16(2, 0x0800, true);        // names are UTF-8
    common.setUint16(4, 8, true);             // deflate
    common.setUint16(6, time, true);
    common.setUint16(8, date, true);
    common.setUint32(10, f.crc, true);
    common.setUint32(14, f.packed.size, true);
    common.setUint32(18, f.size, true);
    common.setUint16(22, name.length, true);
    parts.push(new Uint8Array([0x50, 0x4b, 3, 4]), common.buffer, name, f.packed);

    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, offset, true);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), common.buffer, tail.buffer, name);
    offset += 30 + name.length + f.packed.size;
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/**
 * Open a zip `zipOf` wrote (or any plain deflate / stored one).
 * @returns {Promise<{names:string[], text:(name:string)=>Promise<{text:string, bytes:Uint8Array}>}>}
 *   `text` throws when the file is missing, will not unpack, or fails its CRC
 */
export async function openZip(blob) {
  const bytesAt = async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer());
  const tail = await bytesAt(Math.max(0, blob.size - 65557), blob.size);
  let at = tail.length - 22;
  const view = new DataView(tail.buffer);
  while (at >= 0 && view.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) throw new Error('This is not a zip file, or its end is missing.');
  const count = view.getUint16(at + 10, true);
  const size = view.getUint32(at + 12, true);
  const start = view.getUint32(at + 16, true);
  const dirBytes = await bytesAt(start, start + size);
  const dir = new DataView(dirBytes.buffer);
  const files = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (dir.getUint32(p, true) !== 0x02014b50) throw new Error('The zip’s list of files is damaged.');
    const n = dir.getUint16(p + 28, true);
    files.set(dec.decode(dirBytes.subarray(p + 46, p + 46 + n)), {
      method: dir.getUint16(p + 10, true),
      crc: dir.getUint32(p + 16, true),
      packed: dir.getUint32(p + 20, true),
      offset: dir.getUint32(p + 42, true),
    });
    p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return {
    names: [...files.keys()],
    async text(name) {
      const f = files.get(name);
      if (!f) throw new Error(`${name} is not in the zip.`);
      const head = new DataView((await bytesAt(f.offset, f.offset + 30)).buffer);
      const from = f.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const body = blob.slice(from, from + f.packed);
      const bytes = new Uint8Array(await (f.method === 0
        ? body
        : through(body, new DecompressionStream('deflate-raw'))).arrayBuffer());
      if (crc32(bytes) !== f.crc) throw new Error(`${name} is damaged.`);
      return { text: dec.decode(bytes), bytes };
    },
  };
}
