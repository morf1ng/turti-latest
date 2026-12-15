import { ok, fail, methodNotAllowed } from "../http.js";
import { ZONES } from "../../js/catalog.js";
import { searchCities as cdekCities } from "../delivery/cdek.js";

async function dadataSuggest(q) {
  const token = process.env.DADATA_TOKEN;
  if (!token) return null;
  const res = await fetch("https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/address", {
    signal: AbortSignal.timeout(6000),
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Token ${token}`,
    },
    body: JSON.stringify({
      query: q,
      count: 8,
      from_bound: { value: "city" },
      to_bound: { value: "settlement" },
      locations: [{ country: "Россия" }],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return (data.suggestions || []).map((s) => ({
    city: s.data.city || s.data.settlement || s.value.split(",")[0],
    label: s.value,
    code: null, // Код КЛАДР не является идентификатором города СДЭК.
    postal: s.data.postal_code || "",
  }));
}

function fallbackCities(q) {
  const ql = q.toLowerCase();
  const found = new Set();
  const items = [];
  for (const z of Object.values(ZONES)) {
    for (const c of z.cities) {
      if (c.includes(ql) || ql.includes(c)) {
        const city = c.charAt(0).toUpperCase() + c.slice(1);
        if (!found.has(city)) {
          found.add(city);
          items.push({ city, label: city, code: null, postal: "" });
        }
      }
    }
  }
  if (!items.length && ql.length >= 2) {
    items.push({ city: q, label: q, code: null, postal: "" });
  }
  return items.slice(0, 8);
}

export async function handle(req, res) {
  if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);

  const q = String(req.query.q || "").trim();
  if (q.length < 2) return ok(res, { items: [] });

  for (const suggest of [cdekCities, dadataSuggest]) {
    const items = await suggest(q).catch(() => null);
    if (items?.length) return ok(res, { items });
  }
  ok(res, { items: fallbackCities(q) });
}
