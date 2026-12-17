import { api } from "../../../scripts/api.js";
import { FLOYO_SHARED_SERVER } from "../shared/floyo.mjs";
import { pixUpload } from "../shared/api_url.mjs";

// FLOYO: the editor server's own input folder is not where a run happens, and
// it is shared by every team. Layers, masks and the composite go to Floyo's
// file storage instead, through core's upload (Floyo routes it to the team's
// files). It answers with "#inputs/pixaroma/<file>", which Python joins onto
// the input folder exactly where Floyo puts the file before a run.
async function floyoUploadPng(dataURL, filename) {
  const src = String(dataURL || "");
  const blob = await (await fetch(src.startsWith("data:") ? src : `data:image/png;base64,${src}`)).blob();
  const body = new FormData();
  body.append("image", new File([blob], filename, { type: "image/png" }));
  body.append("type", "input");
  body.append("subfolder", "pixaroma");
  body.append("overwrite", "true");
  const res = await pixUpload(body);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.name) throw new Error(data?.error || `upload failed (${res.status})`);
  const name = String(data.name);
  return name.startsWith("#inputs/") ? name : `#inputs/pixaroma/${name.split("/").pop()}`;
}

const safeId = (id) => String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || String(Date.now());

// NOTE: pass fetchApi the BARE route - do NOT wrap it in pixApiUrl().
// fetchApi already ends with `this.apiURL(route)`, so wrapping applies the
// prefix TWICE. It looks fine on localhost (api_base is "" and apiURL's
// `startsWith("/api")` guard makes the second pass a no-op) but on a hosted
// ComfyUI served under a sub-path it yields /base/api/base/api/... -> 404.
// pixApiUrl is for RAW fetch()/src= urls only.
export const PixaromaAPI = {
  // Accept either a model id ("u2net" / "isnet-general-use" / etc.)
  // or a legacy quality tier ("normal" / "high"). Backend now maps
  // both to a real model name and returns `modelUsed`.
  async removeBg(b64, model = "auto") {
    const res = await api.fetchApi("/pixaroma/remove_bg", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: b64, model }),
    });
    return await res.json();
  },

  // Ask the backend which rembg models are installed / available /
  // already downloaded. Used by the composer panel to build the
  // quality dropdown and show status + install hints.
  async removeBgInfo() {
    try {
      const res = await api.fetchApi("/pixaroma/remove_bg_info", { method: "GET" });
      return await res.json();
    } catch (e) {
      return { rembgInstalled: false, models: [] };
    }
  },

  async uploadLayer(id, b64) {
    if (FLOYO_SHARED_SERVER) return { path: await floyoUploadPng(b64, `layer_${safeId(id)}.png`) };
    const res = await api.fetchApi("/pixaroma/api/layer/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ layer_id: id, image: b64 }),
    });
    return await res.json();
  },

  async saveProject(projId, finalDataURL) {
    if (FLOYO_SHARED_SERVER) {
      try {
        return { status: "success", composite_path: await floyoUploadPng(finalDataURL, `composite_${safeId(projId)}.png`) };
      } catch (e) {
        return { status: "error", error: e?.message || String(e) };
      }
    }
    const res = await api.fetchApi("/pixaroma/api/project/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projId, image_merged: finalDataURL }),
    });
    return await res.json();
  },
};
