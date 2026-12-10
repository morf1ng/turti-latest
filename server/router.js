/**
 * Все адреса /api/* . Тот же список, что раньше жил в одной функции Vercel.
 */
import { fail } from "./http.js";

const ROUTES = {
  admin: () => import("./routes/admin.js").then((m) => m.handle),
  "blob-upload": () => import("./routes/blob-upload.js").then((m) => m.handle),
  catalog: () => import("./routes/catalog.js").then((m) => m.handle),
  cities: () => import("./routes/cities.js").then((m) => m.handle),
  "cron-reminders": () => import("./routes/cron-reminders.js").then((m) => m.handle),
  delivery: () => import("./routes/delivery.js").then((m) => m.handle),
  media: () => import("./routes/media.js").then((m) => m.handle),
  order: () => import("./routes/order.js").then((m) => m.handle),
  pay: () => import("./routes/pay.js").then((m) => m.handle),
  "pay-webhook": () => import("./routes/pay-webhook.js").then((m) => m.handle),
  "push-test": () => import("./routes/push-test.js").then((m) => m.handle),
  "push-unsubscribe": () => import("./routes/push-unsubscribe.js").then((m) => m.handle),
  pvz: () => import("./routes/pvz.js").then((m) => m.handle),
  reviews: () => import("./routes/reviews.js").then((m) => m.handle),
  surprise: () => import("./routes/surprise.js").then((m) => m.handle),
  track: () => import("./routes/track.js").then((m) => m.handle),
  upload: () => import("./routes/upload.js").then((m) => m.handle),
};

export function routeFromRequest(req) {
  const parts = req.query && req.query.path;
  if (Array.isArray(parts) && parts.length) return parts.map(decodeURIComponent).join("/");
  if (typeof parts === "string" && parts) return decodeURIComponent(parts);

  const raw = String(req.url || "");
  const m = raw.match(/\/api\/([^?#]+)/);
  if (m) return decodeURIComponent(m[1]).replace(/\/+$/, "");
  return "";
}

export async function handleApi(req, res) {
  const route = routeFromRequest(req);
  const load = ROUTES[route];
  if (!load) return fail(res, 404, "API route not found", { route: route || null });
  const handle = await load();
  return handle(req, res);
}
