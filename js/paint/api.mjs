import { api } from "../../../scripts/api.js";
import { FLOYO_SHARED_SERVER, floyoUploadPng, floyoSafeId } from "../shared/floyo.mjs";

// NOTE: pass fetchApi the BARE route - do NOT wrap it in pixApiUrl().
// fetchApi already ends with `this.apiURL(route)`, so wrapping applies the
// prefix TWICE. It looks fine on localhost (api_base is "" and apiURL's
// `startsWith("/api")` guard makes the second pass a no-op) but on a hosted
// ComfyUI served under a sub-path it yields /base/api/base/api/... -> 404.
// pixApiUrl is for RAW fetch()/src= urls only.
export const PaintAPI = {
  async saveComposite(projectId, dataURL) {
    // FLOYO: to the team's files (see floyoUploadPng).
    if (FLOYO_SHARED_SERVER) {
      return { status: "success", composite_path: await floyoUploadPng(dataURL, `paint_composite_${floyoSafeId(projectId)}.png`) };
    }
    const res = await api.fetchApi("/pixaroma/api/paint/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projectId, image_merged: dataURL }),
    });
    return await res.json();
  },

  async uploadLayer(layerId, dataURL) {
    if (FLOYO_SHARED_SERVER) return { path: await floyoUploadPng(dataURL, `layer_${floyoSafeId(layerId)}.png`) };
    const res = await api.fetchApi("/pixaroma/api/layer/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ layer_id: layerId, image: dataURL }),
    });
    return await res.json();
  },

  // Shared backend route — same one the Image Composer uses. Server
  // side accepts either a model id ("u2net" / "isnet-general-use" /
  // "birefnet-general") or "auto" (best available falls through).
  async removeBg(dataURL, model = "auto") {
    const res = await api.fetchApi("/pixaroma/remove_bg", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: dataURL, model }),
    });
    return await res.json();
  },

  async removeBgInfo() {
    try {
      const res = await api.fetchApi("/pixaroma/remove_bg_info", {
        method: "GET",
      });
      return await res.json();
    } catch {
      return { rembgInstalled: false, models: [] };
    }
  },
};
