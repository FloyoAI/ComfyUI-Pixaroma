// AI Prompt, Music Prompt and Video Prompt: the model picked on the node goes to the server as its OWN input,
// `clip_name` (the name ComfyUI's own Load CLIP uses), not inside the state JSON. Services that run a workflow for you
// (Floyo) read the inputs to know which files to fetch, and could not see a name inside that text.
//
// ONE place holds the name: it leaves the state, so in an exported file nobody can change one of two and wonder why
// nothing happens. Python still takes it from the state when `clip_name` is missing (files exported before this).
//
// With a CLIP wired in, the picked model is not used, so it is not announced: a service would fetch 10 GB for nothing.
// It then stays in the state, exactly as before, and so does an empty name.
import { floyoModelList } from "./floyo.mjs";

export const MODEL_INPUT = "clip_name";

/** Moves `st.model` into `inputs.clip_name`. Call it right before the state is written into `inputs`. */
export function sendModelAsInput(inputs, st) {
  const name = typeof st.model === "string" ? st.model.trim() : "";
  if (!name || Array.isArray(inputs.clip)) {
    delete inputs[MODEL_INPUT];
    return st;
  }
  // FLOYO: a workflow saved on Windows names a subfolder with a backslash; the file is fetched by the name in the list.
  const plain = (n) => n.replace(/\\/g, "/");
  inputs[MODEL_INPUT] = (floyoModelList("CLIPLoader", MODEL_INPUT) || []).find((n) => plain(n) === plain(name)) || name;
  delete st.model;
  return st;
}
