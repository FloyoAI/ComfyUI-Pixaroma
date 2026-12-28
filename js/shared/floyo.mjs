// FLOYO: this fork runs on Floyo, where one ComfyUI server is shared by many
// teams and a run's files are kept from the output folder. Controls that reach
// the server's own disk (folder dialogs, Open folder, Save now, Save Output,
// Civitai, own LoRA pictures) are hidden here, and their routes are switched
// off in server_routes.py (FLOYO-DISABLED).

import { pixUpload } from "./api_url.mjs";

export const FLOYO_SHARED_SERVER = true;

/** crossOrigin for an <img> of a /view url. Floyo's file host serves the file
 *  only with the user's cookie, which "anonymous" leaves out (the image fails). */
export const VIEW_IMG_CORS = FLOYO_SHARED_SERVER ? "use-credentials" : "anonymous";

/** The url for an <img> that uses VIEW_IMG_CORS. Floyo's file host sends its
 *  CORS headers only when the browser asks for them, so once a plain <img> has
 *  loaded a url, the cached copy makes the same url fail here. The preview on
 *  the node and the editor often ask in the same millisecond, so their "t=" is
 *  equal. A mark of its own keeps the two apart. data: and blob: stay as is.
 *  @param {string} url  @returns {string} */
export function viewImgUrl(url) {
  if (!FLOYO_SHARED_SERVER || typeof url !== "string" || !/^(https?:|\/)/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}cors=1`;
}

/** Floyo fetches a run's input files before the run, but only files that a
 *  prompt value names on its own: a file named inside a node's JSON state is
 *  not fetched, and the node then finds nothing. This lists such names in
 *  Floyo's multi-file form, for one extra input that the node does not declare
 *  (ComfyUI skips it). "#inputs/..." stays as it is; "<path> [temp]" and
 *  "<path> [output]" become Floyo's (as-input) form, which lands the file at the
 *  same temp/ or output/ path the node reads. Anything else is left out.
 *  @param {Array<string>} names  @returns {string|null} */
export function floyoInputFiles(names) {
  const refs = [];
  for (const n of names) {
    if (typeof n !== "string" || !n || /[\r\n]/.test(n)) continue;
    const m = n.match(/^(.+) \[(temp|output)\]$/);
    const ref = m ? `(as-input)#${m[2] === "temp" ? "temp" : "outputs"}/${m[1]}`
      : n.startsWith("#inputs/") ? n : null;
    if (ref && !refs.includes(ref)) refs.push(ref);
  }
  return refs.length ? ["__FLOYO_INPUT_FILES__", ...refs].join("\n") : null;
}

/** The model files one of ComfyUI's own loaders offers, from the node
 *  definitions the page already has. It is the list that loader shows, so it
 *  holds what this team may use, and the server's models folder is not read.
 *  @param {string} nodeClass  @param {string} input
 *  @returns {Array<string>|null} null when there is no such list */
export function floyoModelList(nodeClass, input) {
  const spec = window.LiteGraph?.registered_node_types?.[nodeClass]?.nodeData?.input?.required?.[input];
  const list = Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
  return Array.isArray(list) ? list.filter((n) => typeof n === "string") : null;
}

/** FLOYO: an editor's server folder is not where a run happens, and it is
 *  shared by every team. Upload a PNG (data URL or bare base64) through core's
 *  upload instead: Floyo routes it to the team's files and answers with
 *  "#inputs/pixaroma/<file>", which Python joins onto the input folder exactly
 *  where Floyo puts the file before a run.
 *  @returns {Promise<string>} the "#inputs/..." name */
export async function floyoUploadPng(dataURL, filename) {
  return floyoUploadFile(dataURL, filename, "pixaroma", "image/png");
}

/** Any file (a Blob, a data URL, or bare base64 of `mime`) into input/<subfolder> of
 *  the team's files, the same way. @returns {Promise<string>} "#inputs/..." */
export async function floyoUploadFile(dataURL, filename, subfolder, mime = "application/octet-stream") {
  const src = dataURL instanceof Blob ? null : String(dataURL || "");
  const blob = src === null ? dataURL : await (await fetch(src.startsWith("data:") ? src : `data:${mime};base64,${src}`)).blob();
  const body = new FormData();
  body.append("image", new File([blob], filename, { type: blob.type || mime }));
  body.append("type", "input");
  body.append("subfolder", subfolder);
  body.append("overwrite", "true");
  const res = await pixUpload(body);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.name) throw new Error(data?.error || `upload failed (${res.status})`);
  const name = String(data.name);
  return name.startsWith("#inputs/") ? name : `#inputs/${subfolder ? `${subfolder}/` : ""}${name.split("/").pop()}`;
}

/** File-name-safe id, as the server routes made them. */
export const floyoSafeId = (id) => String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || String(Date.now());

let _lifts = 0;
let _saved = null;

/** Floyo draws its sidebar, Run bar and buttons over the canvas frame, so a
 *  full-screen editor opened inside the frame sits behind them. While the
 *  editor's overlay is on the page, lift the frame above them. It goes back
 *  when the returned function is called, or by itself once the overlay leaves
 *  the page, so no way of closing the editor can leave the frame lifted.
 *  Does nothing outside Floyo.
 *  @param {HTMLElement} overlay  @returns {() => void} */
export function floyoFrameOnTop(overlay) {
  let box = null;
  try {
    box = window.parent?.floyo ? window.frameElement?.parentElement : null;
  } catch (_e) {
    box = null;
  }
  if (!box || !overlay) return () => {};
  if (_lifts++ === 0) {
    _saved = [box.style.position, box.style.zIndex];
    box.style.position = "relative";
    box.style.zIndex = "5000";
  }
  let done = false;
  const lower = () => {
    if (done) return;
    done = true;
    clearInterval(watch);
    if (--_lifts === 0 && _saved) {
      box.style.position = _saved[0];
      box.style.zIndex = _saved[1];
      _saved = null;
    }
  };
  const watch = setInterval(() => {
    if (!overlay.isConnected) lower();
  }, 500);
  return lower;
}

const STYLE_ID = "pix-floyo-style";

/** Hide elements for good. A class with !important wins over the inline
 *  display the pack's own code sets when it shows or hides a button. */
export function floyoHide(...els) {
  if (!document.getElementById(STYLE_ID)) {
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = ".pix-floyo-off{display:none !important;}";
    document.head.appendChild(s);
  }
  for (const e of els) if (e && e.classList) e.classList.add("pix-floyo-off");
}

/** Start a run the way Floyo's own Run button does. A run that node code starts
 *  with app.queuePrompt does run, but Floyo's app does not track it, so its
 *  results never reach the canvas. Floyo's parent app queues it instead and
 *  sends the prompt a moment AFTER this returns, so a one-shot setting that the
 *  prompt hooks read must stay set until they have read it.
 *  @param {Array<string>} [targets]  output node ids to run; left out = the whole workflow, like Run
 *  @returns {boolean} false when not on Floyo (then queue the normal way) */
export function floyoQueueRun(targets) {
  const floyo = window.parent !== window ? window.parent.floyo : null;
  if (typeof floyo?.enqueuePartialRun !== "function") return false;
  floyo.enqueuePartialRun(0, 1, targets);
  return true;
}
