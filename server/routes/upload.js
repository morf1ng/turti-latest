import { ok, fail, methodNotAllowed } from "../http.js";
import { checkRateLimit } from "../spam.js";
import { requireAdmin } from "../auth.js";
import { validateUpload, validateVideoUpload, uploadBlob, videoMaxBytes } from "../blob.js";
import { setStoryVideo } from "../story-video.js";
import { IncomingForm } from "formidable";
import fs from "fs/promises";

function parseForm(req) {
  return new Promise((resolve, reject) => {
    const form = new IncomingForm({
      maxFileSize: videoMaxBytes(),
      multiples: false,
    });
    form.parse(req, (err, _fields, files) => {
      if (err) reject(err);
      else resolve(files);
    });
  });
}

export async function handle(req, res) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);

  const folder = String(req.query.folder || "reviews");
  const adminFolder = folder === "products" || folder === "story" || folder === "gallery";
  if (adminFolder) {
    const auth = requireAdmin(req, res);
    if (!auth.ok) return fail(res, auth.status, auth.error, { hint: auth.hint });
  } else if (folder !== "reviews") {
    return fail(res, 400, "Неизвестная папка");
  } else {
    const rl = await checkRateLimit(req, "upload");
    if (!rl.ok) return fail(res, 429, rl.error);
  }

  let tempPath = "";
  try {
    const files = await parseForm(req);
    const raw = files.file;
    const file = Array.isArray(raw) ? raw[0] : raw;
    if (!file) return fail(res, 400, "Файл не передан");
    tempPath = file.filepath || file.path || "";

    const type = String(file.mimetype || "");
    const name = file.originalFilename || file.name || "file";
    const isVideo = folder === "story" || folder === "gallery" || type.startsWith("video/");

    if (isVideo) {
      const check = validateVideoUpload({ type, size: file.size, name });
      if (!check.ok) return fail(res, 400, check.error);
      const dest = folder === "story" ? "site/story" : folder === "gallery" ? "products/gallery" : "reviews";
      const buffer = await fs.readFile(tempPath);
      const uploaded = await uploadBlob(name, buffer, type || "video/mp4", dest);
      if (!uploaded.ok) return fail(res, 503, uploaded.error);
      if (folder === "story") {
        await setStoryVideo({ url: uploaded.url, contentType: type || "video/mp4", name });
      }
      return ok(res, { url: uploaded.url, contentType: type });
    }

    const check = validateUpload({ type, size: file.size });
    if (!check.ok) return fail(res, 400, check.error);
    const buffer = await fs.readFile(tempPath);
    const uploaded = await uploadBlob(name, buffer, type, folder === "products" ? "products" : "reviews");
    if (!uploaded.ok) return fail(res, 503, uploaded.error);
    return ok(res, { url: uploaded.url });
  } catch (e) {
    const tooBig = /maxFileSize|bigger than/i.test(String(e && e.message));
    fail(res, tooBig ? 400 : 500, tooBig ? `Файл больше ${Math.round(videoMaxBytes() / (1024 * 1024))} МБ.` : e.message || "Файл не загрузился");
  } finally {
    if (tempPath) fs.unlink(tempPath).catch(() => {});
  }
}
