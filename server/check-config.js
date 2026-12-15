// Запуск из /opt/turti: node --env-file=.env server/check-config.js
// Не создаёт заказы, платежи или отправления. Не печатает значения ключей.
import { checkShop, yookassaConfigured } from "./yookassa.js";
import { readFileSync } from "node:fs";

const env = process.env;
const missing = names => names.filter(k => !env[k]?.trim());
function report(title, ...names) {
  const absent = missing(names);
  console.log(title, absent.length ? "— не заполнены " + absent.join(", ") : "— параметры заполнены");
}

for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z_0-9]+)=.*\s+#/);
  if (m) {
    console.error("Перенесите комментарий на отдельную строку для", m[1]);
    process.exitCode = 1;
  }
}
report("ЮKassa", "SITE_URL", "YOOKASSA_SHOP_ID", "YOOKASSA_SECRET_KEY");
if (!yookassaConfigured()) {
  console.log("Проверьте HTTPS-адрес, ключи, YOOKASSA_VAT_CODE и YOOKASSA_PAYMENT_MODE. Пока доступны заявки.");
  process.exitCode = 1;
} else {
  try {
    const shop = await checkShop();
    console.log("ЮKassa — доступ подтверждён.", shop.test ? "Тестовый магазин." : "Рабочий магазин.",
      "Статус", shop.status, "Способы оплаты", shop.methods?.join(", ") || "не указаны");
    if (shop.status !== "enabled") process.exitCode = 1;
  } catch (error) {
    console.error("Не удалось проверить магазин.", error.message);
    process.exitCode = 1;
  }
}
report("СДЭК", "CDEK_ACCOUNT", "CDEK_PASSWORD", "CDEK_FROM_CODE");
report("Ozon", "OZON_CLIENT_ID", "OZON_CLIENT_SECRET");
report("Почта, тариф", "POST_FROM_INDEX");
report("Почта, создание отправлений", "POST_ACCESS_TOKEN", "POST_USER_KEY", "POST_FROM_INDEX");
report("Карта ПВЗ (иначе доступен список)", "YMAPS_KEY");
report("Уведомления в Telegram", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID");
console.log("Доставка TURTI в Махачкале", env.TURTI_MANUAL_DELIVERY === "0" ? "выключена" :
  /^\d{1,6}$/.test(env.TURTI_DELIVERY_COST || "") ? "по фиксированному тарифу" : "по согласованию");
