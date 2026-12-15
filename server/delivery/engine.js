import { zoneForCity, ZONES } from "../../js/catalog.js";
import { orderWeight, goodsTotal } from "../catalog-store.js";
import { isMakhachkala } from "./util.js";
import * as turti from "./turti.js";
import * as pickup from "./pickup.js";
import * as ozon from "./ozon.js";
import * as cdek from "./cdek.js";
import * as post from "./post.js";

export function hasFinalRate(option) {
  return Boolean(option && !option.estimated && !option.quoteOnRequest &&
    Number.isFinite(option.cost) && option.cost >= 0);
}

export async function resolveDelivery(body) {
  const items = body.items || [];
  const city = String(body.city || "").trim();
  if (!city) return { ok: false, error: "Укажите город" };

  const ctx = {
    city,
    cityCode: body.cityCode || null,
    postIndex: body.postIndex || body.postal || null,
    postal: body.postal || body.postIndex || null,
    weightKg: await orderWeight(items),
    goods: await goodsTotal(items),
    payMethod: body.payMethod || "online",
  };

  // Не предлагаем ПВЗ по таблице, если перевозчик не подтвердил тариф.
  const providers = isMakhachkala(city) ? [turti, pickup] : [ozon, cdek, post];
  const results = await Promise.allSettled(providers.map(p => p.getOptions(ctx)));
  const options = results.flatMap(r => r.status === "fulfilled" ? r.value : [])
    .filter(o => !o.unavailable && (o.quoteOnRequest || hasFinalRate(o)));
  const zone = zoneForCity(city);
  const zoneName = ZONES[zone]?.name || "";

  if (!options.length) {
    const tg = process.env.TELEGRAM_PUBLIC_URL || "https://t.me/turti_shop";
    return {
      ok: true,
      options: [],
      zone,
      zoneName,
      anyEstimated: false,
      message: `Не нашли удобный способ доставки? Напишите лично TURTI в Telegram: ${tg}`,
      telegramUrl: tg,
    };
  }

  return {
    ok: true,
    options,
    zone,
    zoneName,
    cityCode: ctx.cityCode,
    anyEstimated: options.some((o) => o.estimated),
  };
}

export async function resolvePvz(provider, city, cityCode, postIndex) {
  if (provider === "ozon") return ozon.getPoints(city);
  if (provider === "cdek") return cdek.getPoints(city, cityCode);
  if (provider === "post") return post.getPoints(city, postIndex);
  return [];
}

export function findOption(options, method) {
  return (options || []).find((o) => o.method === method) || null;
}
