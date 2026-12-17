// FLOYO: this fork runs on Floyo, where one ComfyUI server is shared by many
// teams and a run's files are kept from the output folder. Controls that reach
// the server's own disk (folder dialogs, Open folder, Save now, Save Output,
// Civitai, own LoRA pictures) are hidden here, and their routes are switched
// off in server_routes.py (FLOYO-DISABLED).

export const FLOYO_SHARED_SERVER = true;

/** crossOrigin for an <img> of a /view url. Floyo's file host serves the file
 *  only with the user's cookie, which "anonymous" leaves out (the image fails). */
export const VIEW_IMG_CORS = FLOYO_SHARED_SERVER ? "use-credentials" : "anonymous";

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
