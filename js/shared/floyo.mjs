// FLOYO: this fork runs on Floyo, where one ComfyUI server is shared by many
// teams and a run's files are kept from the output folder. Controls that reach
// the server's own disk (folder dialogs, Open folder, Save now, Save Output,
// Civitai, own LoRA pictures) are hidden here, and their routes are switched
// off in server_routes.py (FLOYO-DISABLED).

export const FLOYO_SHARED_SERVER = true;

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
 *  @param {Array<string>} targets  output node ids to run
 *  @returns {boolean} false when not on Floyo (then queue the normal way) */
export function floyoQueueRun(targets) {
  const floyo = window.parent !== window ? window.parent.floyo : null;
  if (typeof floyo?.enqueuePartialRun !== "function") return false;
  floyo.enqueuePartialRun(0, 1, targets);
  return true;
}
