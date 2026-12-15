import { optionBase, isMakhachkala } from "./util.js";

export const id = "turti_manual";

export async function getOptions(ctx) {
  if (!isMakhachkala(ctx.city)) return [];
  if (process.env.TURTI_MANUAL_DELIVERY === "0") return [];
  const price = process.env.TURTI_DELIVERY_COST?.trim();
  const fixed = /^\d{1,6}$/.test(price || "");
  return [
    optionBase("turti_manual", "Доставка TURTI", "turti", {
      days: "по договорённости",
      cost: fixed ? Number(price) : null,
      quoteOnRequest: !fixed,
      note: fixed ? "по договорённости" : "Стоимость уточнит менеджер",
    }),
  ];
}
