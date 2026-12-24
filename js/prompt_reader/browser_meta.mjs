// FLOYO: Prompt Reader's live readout, read in the browser.
//
// On Floyo an uploaded picture lives in Floyo's storage, not on the ComfyUI
// server's disk, so /pixaroma/api/prompt_reader/extract (which opens the file
// on that disk) is switched off. Here the browser fetches the picture through
// its normal /view link, reads the text metadata itself (the same keys as
// nodes/_prompt_reader_helpers.read_png_text_chunks + _exif_text_chunks), and
// sends only the "prompt" and "parameters" text to
// /pixaroma/api/prompt_reader/extract_chunks, which runs the same prompt walker
// on that text without opening any file.

import { pixApiUrl } from "../shared/api_url.mjs";

const MAX_BYTES = 64 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8");
const latin1 = new TextDecoder("latin1");

function viewUrlFor(filename) {
  let name = String(filename || "").trim();
  let type = "input";
  const ann = /^(.*?)\s*\[(input|output|temp)\]$/.exec(name);
  if (ann) {
    name = ann[1];
    type = ann[2];
  }
  name = name.replace(/\\/g, "/");
  const cut = name.lastIndexOf("/");
  const subfolder = cut >= 0 ? name.slice(0, cut) : "";
  const file = cut >= 0 ? name.slice(cut + 1) : name;
  const q = new URLSearchParams({ filename: file, type, subfolder });
  return pixApiUrl("/view?" + q.toString());
}

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function startsWith(bytes, at, ascii) {
  for (let i = 0; i < ascii.length; i++) if (bytes[at + i] !== ascii.charCodeAt(i)) return false;
  return true;
}

// ── PNG: tEXt / zTXt / iTXt chunks, plus an eXIf chunk ─────────────────────
async function readPng(bytes) {
  const text = {};
  let exif = null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8;
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p);
    const type = latin1.decode(bytes.subarray(p + 4, p + 8));
    const d0 = p + 8;
    const d1 = d0 + len;
    if (d1 > bytes.length) break;
    const data = bytes.subarray(d0, d1);
    try {
      if (type === "tEXt") {
        const z = data.indexOf(0);
        if (z > 0) text[latin1.decode(data.subarray(0, z))] = latin1.decode(data.subarray(z + 1));
      } else if (type === "zTXt") {
        const z = data.indexOf(0);
        if (z > 0) text[latin1.decode(data.subarray(0, z))] = latin1.decode(await inflate(data.subarray(z + 2)));
      } else if (type === "iTXt") {
        const z = data.indexOf(0);
        if (z > 0) {
          const compressed = data[z + 1] === 1;
          const langEnd = data.indexOf(0, z + 3);
          const transEnd = langEnd >= 0 ? data.indexOf(0, langEnd + 1) : -1;
          if (transEnd >= 0) {
            const body = data.subarray(transEnd + 1);
            text[utf8.decode(data.subarray(0, z))] = utf8.decode(compressed ? await inflate(body) : body);
          }
        }
      } else if (type === "eXIf") {
        exif = data;
      } else if (type === "IEND") {
        break;
      }
    } catch (_e) {
      /* one broken chunk must not hide the others */
    }
    p = d1 + 4; // skip the CRC
  }
  return { text, exif };
}

// ── JPG: the APP1 "Exif" segment ───────────────────────────────────────────
function readJpegExif(bytes) {
  let p = 2;
  while (p + 4 <= bytes.length && bytes[p] === 0xff) {
    const marker = bytes[p + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan / end of image
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (marker === 0xe1 && startsWith(bytes, p + 4, "Exif\0\0")) {
      return bytes.subarray(p + 10, p + 2 + len);
    }
    p += 2 + len;
  }
  return null;
}

// ── WebP: the RIFF "EXIF" chunk ────────────────────────────────────────────
function readWebpExif(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 12;
  while (p + 8 <= bytes.length) {
    const type = latin1.decode(bytes.subarray(p, p + 4));
    const len = dv.getUint32(p + 4, true);
    const data = bytes.subarray(p + 8, p + 8 + len);
    if (type === "EXIF") return startsWith(data, 0, "Exif\0\0") ? data.subarray(6) : data;
    p += 8 + len + (len & 1);
  }
  return null;
}

// ── TIFF (EXIF) reader: IFD0 Make / Model / ImageDescription, Exif UserComment
function readTiffTags(tiff) {
  const out = { ifd0: new Map(), exif: new Map() };
  if (!tiff || tiff.length < 8) return out;
  const le = tiff[0] === 0x49 && tiff[1] === 0x49;
  if (!le && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return out;
  const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = (o) => dv.getUint16(o, le);
  const u32 = (o) => dv.getUint32(o, le);
  const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 };
  const readIfd = (off, into) => {
    if (off <= 0 || off + 2 > tiff.length) return;
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > tiff.length) break;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      if (type === 4 && count === 1) {
        into.set(tag, u32(e + 8));
        continue;
      }
      const size = (SIZES[type] || 0) * count;
      if (!size) continue;
      const at = size <= 4 ? e + 8 : u32(e + 8);
      if (at + size > tiff.length) continue;
      into.set(tag, tiff.subarray(at, at + size));
    }
  };
  readIfd(u32(4), out.ifd0);
  const exifOff = out.ifd0.get(0x8769);
  if (typeof exifOff === "number") readIfd(exifOff, out.exif);
  return out;
}

// Same decisions as _decode_user_comment.
function decodeUserComment(raw) {
  if (!(raw instanceof Uint8Array) || raw.length < 8) return "";
  const head = latin1.decode(raw.subarray(0, 8));
  const body = raw.subarray(8);
  const clean = (s) => s.replace(/\0/g, "");
  if (head.startsWith("ASCII")) return clean(latin1.decode(body));
  if (head.startsWith("UTF8")) return clean(utf8.decode(body));
  if (body[0] === 0xfe && body[1] === 0xff) return clean(new TextDecoder("utf-16be").decode(body.subarray(2)));
  if (body[0] === 0xff && body[1] === 0xfe) return clean(new TextDecoder("utf-16le").decode(body.subarray(2)));
  if (body.indexOf(0) < 0) return utf8.decode(body);
  const sample = body.subarray(0, 1000);
  let even = 0;
  let odd = 0;
  for (let i = 0; i + 1 < sample.length; i += 2) {
    if (sample[i] === 0) even++;
    if (sample[i + 1] === 0) odd++;
  }
  const enc = odd > even ? "utf-16le" : "utf-16be";
  return clean(new TextDecoder(enc).decode(body.subarray(0, body.length - (body.length % 2))));
}

// Same decisions as _exif_text_chunks.
function exifTextChunks(tiff) {
  const out = {};
  const { ifd0, exif } = readTiffTags(tiff);
  for (const tag of [0x010f, 0x0110, 0x010e]) {
    let v = ifd0.get(tag);
    if (!(v instanceof Uint8Array)) continue;
    v = utf8.decode(v).replace(/\0+$/, "");
    const i = v.indexOf(":");
    if (i < 0) continue;
    const key = v.slice(0, i).trim().toLowerCase();
    const body = v.slice(i + 1);
    if ((key === "prompt" || key === "workflow") && body.trim() && !(key in out)) out[key] = body;
  }
  const stripped = decodeUserComment(exif.get(0x9286)).trim();
  let parsed = null;
  if (stripped.startsWith("{")) {
    try {
      parsed = JSON.parse(stripped);
    } catch (_e) {
      parsed = null; // an A1111 prompt may itself start with "{"
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Object.keys(parsed).length) {
      if ("prompt" in parsed || "workflow" in parsed) {
        for (const k of ["prompt", "workflow"]) {
          let v = parsed[k];
          if (v && typeof v === "object") v = JSON.stringify(v);
          if (typeof v === "string" && v.trim() && !(k in out)) out[k] = v;
        }
      } else {
        const nodes = {};
        for (const [k, n] of Object.entries(parsed)) {
          if (n && typeof n === "object" && "class_type" in n) nodes[k] = n;
        }
        if (Object.keys(nodes).length && !("prompt" in out)) out.prompt = JSON.stringify(nodes);
      }
    }
  }
  if (parsed === null && stripped && (stripped.includes("Steps: ") || stripped.includes("Negative prompt:"))) {
    if (!("parameters" in out)) out.parameters = stripped;
  }
  return out;
}

export async function readImageTextChunks(bytes) {
  let text = {};
  let exif = null;
  if (startsWith(bytes, 0, "\x89PNG\r\n\x1a\n")) {
    ({ text, exif } = await readPng(bytes));
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    exif = readJpegExif(bytes);
  } else if (startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP")) {
    exif = readWebpExif(bytes);
  }
  const out = { ...text };
  if (exif) {
    for (const [k, v] of Object.entries(exifTextChunks(exif))) if (!(k in out)) out[k] = v;
  }
  return out;
}

export async function extractPromptInBrowser(filename) {
  if (!filename) return { found: false, message: "No image selected." };
  let bytes;
  try {
    const resp = await fetch(viewUrlFor(filename), { credentials: "include", cache: "no-store" });
    if (!resp.ok) return { found: false, message: "Could not open this picture." };
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return { found: false, message: "This picture is too large to read here." };
    bytes = new Uint8Array(buf);
  } catch (_e) {
    return { found: false, message: "Could not open this picture." };
  }
  let chunks;
  try {
    chunks = await readImageTextChunks(bytes);
  } catch (_e) {
    chunks = {};
  }
  const send = {};
  for (const k of ["prompt", "parameters"]) if (typeof chunks[k] === "string" && chunks[k]) send[k] = chunks[k];
  try {
    const resp = await fetch(pixApiUrl("/pixaroma/api/prompt_reader/extract_chunks"), {
      method: "POST",
      // text/plain, not application/json: Floyo's dispatcher reads a JSON body
      // before it proxies the request, so a JSON POST to a pack route never
      // arrives. aiohttp's request.json() does not check the content type.
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ chunks: send }),
    });
    if (!resp.ok) return { found: false, message: `Server error (${resp.status})` };
    return await resp.json();
  } catch (e) {
    return { found: false, message: `Network error: ${e.message}` };
  }
}
