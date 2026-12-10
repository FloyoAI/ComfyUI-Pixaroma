// FLOYO: this fork runs on Floyo, where one ComfyUI server is shared by many
// teams and a run's files are kept from the output folder. Controls that reach
// the server's own disk (folder dialogs, Open folder, Save now, Save Output,
// Civitai, own LoRA pictures) are hidden here, and their routes are switched
// off in server_routes.py (FLOYO-DISABLED).

export const FLOYO_SHARED_SERVER = true;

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
