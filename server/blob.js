/** Фото и видео: на SpaceWeb пишем на диск. На Vercel — в Blob, если он подключён. */

import fs from "fs/promises";
import path from "path";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_ALLOWED = new Set(["video/quicktime", "video/mp4", "video/webm", "video/x-msvideo"]);
const MAX_BYTES = 5 * 1024 * 1024;
const RESERVE_BYTES = 2 * 1024 * 1024 * 1024;

export function localDiskMode() {
  if (process.env.VERCEL && process.env.BLOB_STORE_ID) return false;
  const token = blobReadWriteToken();
  if (isValidReadWriteToken(token)) return false;
  return true;
}

export function uploadRoot() {
  return process.env.UPLOAD_DIR || path.join(process.cwd(), "data", "uploads");
}

export function videoMaxBytes() {
  const fallback = localDiskMode() ? 40 : 500;
  const mb = Number(process.env.VIDEO_MAX_MB || fallback);
  if (!Number.isFinite(mb) || mb <= 0) return fallback * 1024 * 1024;
  return Math.round(mb * 1024 * 1024);
}

export function validateUpload(file) {
  if (!file) return { ok: false, error: "Файл не передан" };
  if (!ALLOWED.has(file.type)) {
    return { ok: false, error: "Допустимы только JPEG, PNG и WebP." };
  }
  if (file.size > MAX_BYTES) {
    return { ok: false, error: "Файл больше 5 МБ." };
  }
  return { ok: true };
}

export function validateVideoUpload(file) {
  if (!file) return { ok: false, error: "Файл не передан" };
  const type = String(file.type || "").toLowerCase();
  const name = String(file.name || file.originalFilename || "").toLowerCase();
  const byExt = name.endsWith(".mov") || name.endsWith(".mp4") || name.endsWith(".webm");
  if (!VIDEO_ALLOWED.has(type) && !byExt) {
    return { ok: false, error: "Допустимы MOV, MP4 и WebM." };
  }
  const max = videoMaxBytes();
  if (file.size > max) {
    return { ok: false, error: `Видео больше ${Math.round(max / (1024 * 1024))} МБ.` };
  }
  return { ok: true };
}

function blobReadWriteToken() {
  return String(process.env.BLOB_READ_WRITE_TOKEN || "").trim();
}

function isPemLikeToken(token) {
  return /BEGIN\s+(PUBLIC|PRIVATE)\s+KEY/i.test(token) || /[\r\n]/.test(token);
}

function isValidReadWriteToken(token) {
  return Boolean(token) && /^vercel_blob_/i.test(token);
}

function oidcConfigured() {
  const storeId = String(process.env.BLOB_STORE_ID || "").trim();
  if (!storeId) return false;
  if (process.env.VERCEL_OIDC_TOKEN) return true;
  return Boolean(process.env.VERCEL);
}

export function blobTokenReady() {
  if (localDiskMode()) return { ok: true, auth: "disk" };

  const token = blobReadWriteToken();

  if (token && isPemLikeToken(token)) {
    return {
      ok: false,
      error: "BLOB_READ_WRITE_TOKEN — не ключ SSH/PGP. Удалите переменную и подключите Blob через Storage.",
    };
  }

  if (oidcConfigured()) return { ok: true, auth: "oidc" };

  if (isValidReadWriteToken(token)) return { ok: true, auth: "token", token };

  if (token) {
    return {
      ok: false,
      error:
        "BLOB_READ_WRITE_TOKEN неверный. Удалите его в Settings → Environment Variables. Storage → Blob → Connect to Project → Redeploy.",
    };
  }

  return {
    ok: false,
    error: "Blob не подключён. Vercel → Storage → Blob → Connect to Project → Redeploy.",
  };
}

function blobErrorMessage(err) {
  const msg = String(err && (err.message || err) || "");
  if (/access denied|valid token|unauthorized|401|403/i.test(msg)) {
    return "Токен Blob не принят. Vercel → Storage → Blob → Connect to Project (удалите старый BLOB_READ_WRITE_TOKEN вручную) → Redeploy.";
  }
  return msg || "Файл не загрузился в Blob.";
}

function safeFolder(folder) {
  const clean = String(folder || "reviews").replace(/\\/g, "/").replace(/\.\./g, "");
  if (!/^[a-z0-9/_-]+$/i.test(clean)) return "reviews";
  return clean;
}

async function freeBytes(dir) {
  try {
    const stat = await fs.statfs(dir);
    return Number(stat.bavail) * Number(stat.bsize);
  } catch {
    return null;
  }
}

async function saveLocal(filename, buffer, folder) {
  const root = uploadRoot();
  await fs.mkdir(root, { recursive: true });
  const free = await freeBytes(root);
  if (free != null && free - buffer.length < RESERVE_BYTES) {
    return { ok: false, error: "На диске сервера мало места. Загрузка временно закрыта." };
  }
  const safe = String(filename || "file").replace(/[^\w.\-]+/g, "-").slice(0, 80) || "file";
  const rel = `${safeFolder(folder)}/${Date.now()}-${safe}`;
  const full = path.join(root, ...rel.split("/"));
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buffer);
  return { ok: true, url: "/uploads/" + rel };
}

export async function uploadBlob(filename, buffer, contentType, folder = "reviews") {
  if (localDiskMode()) return saveLocal(filename, buffer, folder);

  const ready = blobTokenReady();
  if (!ready.ok) return ready;
  try {
    const { put } = await import("@vercel/blob");
    const safe = String(filename || "photo.jpg").replace(/[^\w.\-]+/g, "-");
    const putOpts = { access: "public", contentType };
    const photosToken = String(process.env.PHOTOS_READ_WRITE_TOKEN || "").trim();
    const publicStore = String(process.env.BLOB_PUBLIC_STORE_ID || "").trim();
    if (/^vercel_blob_/i.test(photosToken)) putOpts.token = photosToken;
    else if (publicStore) putOpts.storeId = publicStore;
    else if (ready.auth === "token") putOpts.token = ready.token;
    const blob = await put(`${safeFolder(folder)}/${Date.now()}-${safe}`, buffer, putOpts);
    return { ok: true, url: blob.url };
  } catch (e) {
    return { ok: false, error: blobErrorMessage(e) };
  }
}
