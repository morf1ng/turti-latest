/**
 * Сайт TURTI на обычном сервере (SpaceWeb VPS).
 * Отдаёт страницы и /api. База и фото — на диске.
 */
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { handleApi } from "./server/router.js";
import { initStore, databaseFile } from "./server/kv.js";
import { uploadRoot } from "./server/blob.js";
import { runReminders } from "./server/routes/cron-reminders.js";

const root = path.dirname(fileURLToPath(import.meta.url));

loadEnv(path.join(root, ".env"));

const ALLOWED = new Set([
  ".html", ".css", ".js", ".mjs", ".png", ".jpg", ".jpeg", ".webp", ".gif",
  ".svg", ".ico", ".mp4", ".webm", ".mov", ".woff", ".woff2", ".webmanifest",
]);
const BLOCKED = new Set([
  "server", "api", "node_modules", "data", "deploy", "tests", ".git", ".claude", ".vercel",
]);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i < 1) continue;
    const key = trimmed.slice(0, i).trim();
    let value = trimmed.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    if (value && (process.env[key] == null || process.env[key] === "")) process.env[key] = value;
  }
}

function safeFile(base, rel) {
  const rootResolved = path.resolve(base);
  const full = path.resolve(rootResolved, rel);
  if (full !== rootResolved && !full.startsWith(rootResolved + path.sep)) return null;
  return full;
}

function blocked(rel) {
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  return parts.some((part) => part.startsWith(".") || BLOCKED.has(part));
}

function contentType(file) {
  return TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
}

function sendFile(req, res, file) {
  const stat = fs.statSync(file);
  const type = contentType(file);
  const range = req.headers.range;
  if (range && stat.size > 0 && /^\s*bytes=/.test(range)) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? Number(m[1]) : 0;
    let end = m && m[2] ? Number(m[2]) : stat.size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, {
      "Content-Type": type,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
    });
  const stream = fs.createReadStream(file, { start, end });
  stream.on("error", () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
  stream.pipe(res);
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const cache = ext === ".html" ? "no-cache" : "public, max-age=86400";
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
  });
  const stream = fs.createReadStream(file);
  stream.on("error", () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
  stream.pipe(res);
}

function resolvePage(urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, "");
  if (blocked(rel)) return null;
  const candidates = [];
  if (!rel) candidates.push("index.html");
  else {
    candidates.push(rel);
    if (!path.extname(rel)) {
      candidates.push(rel + ".html");
      candidates.push(path.join(rel, "index.html"));
    }
  }
  for (const candidate of candidates) {
    if (blocked(candidate)) continue;
    const full = safeFile(root, candidate);
    if (!full) continue;
    const ext = path.extname(full).toLowerCase();
    if (ext && !ALLOWED.has(ext)) continue;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  }
  return null;
}

function attachQuery(req) {
  const host = req.headers.host || "127.0.0.1";
  const url = new URL(req.url || "/", `http://${host}`);
  req.query = Object.fromEntries(url.searchParams.entries());
  return url;
}

const server = http.createServer((req, res) => {
  const url = attachQuery(req);
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    handleApi(req, res).catch((err) => {
      if (res.headersSent) return;
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: false, error: err.message || "Ошибка сервера" }));
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.end("Метод не поддерживается");
    return;
  }

  if (url.pathname.startsWith("/uploads/")) {
    const rel = decodeURIComponent(url.pathname.slice("/uploads/".length));
    if (rel.includes("..") || blocked(rel)) {
      res.statusCode = 404;
      res.end("Нет файла");
      return;
    }
    const file = safeFile(uploadRoot(), rel);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.statusCode = 404;
      res.end("Нет файла");
      return;
    }
    if (req.method === "HEAD") {
      res.statusCode = 200;
      res.end();
      return;
    }
    sendFile(req, res, file);
    return;
  }

  const page = resolvePage(url.pathname);
  if (!page) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Страница не найдена");
    return;
  }
  if (req.method === "HEAD") {
    res.statusCode = 200;
    res.end();
    return;
  }
  sendFile(req, res, page);
});

function moscowParts(date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type) => parts.find((p) => p.type === type)?.value || "";
  return { day: `${pick("year")}-${pick("month")}-${pick("day")}`, hour: pick("hour").padStart(2, "0") };
}

let reminderDay = "";
function scheduleReminders() {
  const tick = () => {
    const now = moscowParts(new Date());
    if (now.hour !== "09" || reminderDay === now.day) return;
    reminderDay = now.day;
    runReminders()
      .then((r) => console.log(`Напоминания: ${r.processed}`))
      .catch((err) => console.error("Напоминания не прошли:", err.message));
  };
  setInterval(tick, 15 * 60 * 1000);
  tick();
}

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";

initStore()
  .then((store) => {
    server.listen(port, host, () => {
      console.log(`TURTI слушает http://${host}:${port}`);
      if (store.kind === "sqlite") console.log(`База: ${store.file}`);
      else console.log("База: Vercel KV");
      console.log(`Файлы отзывов: ${uploadRoot()}`);
      console.log(`Файл базы по настройке: ${databaseFile()}`);
    });
    scheduleReminders();
  })
  .catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
