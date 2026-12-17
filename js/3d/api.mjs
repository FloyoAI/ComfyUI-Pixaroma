// Pixaroma 3D — API helpers
//
// NOTE: do NOT wrap these routes in pixApiUrl(). `api.fetchApi` already calls
// `api.apiURL()` on the route it is given, and apiURL is NOT idempotent when
// ComfyUI is served under a sub-path:
//
//   apiURL(e) = e.startsWith("/api") ? api_base + e : api_base + "/api" + e
//
// With api_base "" (localhost) a double wrap is a silent no-op, which is why it
// tests clean. With api_base "/comfy" (a reverse proxy serving ComfyUI at
// https://host/comfy/) the second pass no longer sees a leading "/api" and
// prefixes again:  /comfy/api/comfy/api/pixaroma/api/3d/save  -> 404.
// pixApiUrl is for URLs we hand to fetch/import/img.src OURSELVES, not for
// routes passed to fetchApi.
import { api } from "../../../scripts/api.js";
import { FLOYO_SHARED_SERVER, floyoUploadPng, floyoUploadFile, floyoSafeId } from "../shared/floyo.mjs";

// FLOYO: every file goes to the team's files instead (see floyoUploadPng); the
// answers keep the shape the routes gave.
async function floyoAnswer(key, upload) {
  try {
    return { status: "success", [key]: await upload() };
  } catch (e) {
    return { status: "error", msg: e?.message || String(e) };
  }
}

export class ThreeDAPI {
  static async saveRender(projectId, dataURL) {
    if (FLOYO_SHARED_SERVER) return floyoAnswer("composite_path", () => floyoUploadPng(dataURL, `3d_composite_${floyoSafeId(projectId)}.png`));
    const res = await api.fetchApi("/pixaroma/api/3d/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projectId, image_merged: dataURL }),
    });
    return res.json();
  }

  static async uploadBgImage(projectId, dataURL) {
    if (FLOYO_SHARED_SERVER) return floyoAnswer("path", () => floyoUploadPng(dataURL, `3d_bg_${floyoSafeId(projectId)}.png`));
    const res = await api.fetchApi("/pixaroma/api/3d/bg_upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projectId, image: dataURL }),
    });
    return res.json();
  }

  // Upload a user-supplied 3D model file (GLB / GLTF / OBJ) as a
  // base64 data URL. Backend hashes contents, stores under
  // input/pixaroma/<project>/models/, and returns { status, path }
  // where `path` is the `pixaroma/...` subfolder-relative URL suitable
  // for /view?type=input&subfolder=...&filename=...
  static async uploadModel(projectId, filename, dataURL) {
    if (FLOYO_SHARED_SERVER) {
      // Same folder and name rule as the route, so an OBJ's .mtl and textures keep their links.
      const safeName = String(filename || "").replace(/[^a-zA-Z0-9_\-. ]/g, "_");
      const res = await floyoAnswer("path", () => floyoUploadFile(dataURL, safeName, `pixaroma/${floyoSafeId(projectId)}/models`));
      return res.status === "success" ? { ...res, filename: safeName } : res;
    }
    const res = await api.fetchApi("/pixaroma/api/3d/model_upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project_id: projectId,
        filename,
        data: dataURL,
      }),
    });
    // The backend route is registered at server start; if ComfyUI was
    // running when this plugin was updated the route may not exist yet
    // (HTTP 405 "Method Not Allowed") and the response body will be a
    // non-JSON error page. Surface a friendly message in that case
    // instead of letting res.json() throw "Unexpected non-whitespace
    // character after JSON" deep in the import pipeline.
    if (!res.ok) {
      if (res.status === 405 || res.status === 404) {
        return {
          status: "error",
          msg: "Backend route not registered — restart ComfyUI to load the new model-upload endpoint.",
        };
      }
      return { status: "error", msg: `HTTP ${res.status}` };
    }
    try {
      return await res.json();
    } catch {
      return { status: "error", msg: "Invalid JSON response from server" };
    }
  }
}
