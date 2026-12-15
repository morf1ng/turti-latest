import { ok, fail, methodNotAllowed, readJson } from "../http.js";
import { checkRateLimit } from "../spam.js";
import { validateAndBuildOrder } from "../validate-order.js";
import { saveOrder, markPaymentFailed } from "../orders.js";
import { createPayment, yookassaConfigured } from "../yookassa.js";
import { hasFinalRate } from "../delivery/engine.js";

export async function handle(req, res) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);

  if (!yookassaConfigured()) {
    return fail(res, 503, "Онлайн-оплата пока не подключена.", { code: "PAY_NOT_CONNECTED" });
  }

  const rl = await checkRateLimit(req, "order");
  if (!rl.ok) return fail(res, 429, rl.error);

  try {
    const body = await readJson(req);
    body.payMethod = "online";

    const built = await validateAndBuildOrder(body);
    if (!built.ok) return fail(res, 400, built.error, built);

    const order = built.order;
    if (!hasFinalRate(built.option)) {
      return fail(res, 409, "Стоимость доставки нужно подтвердить. Выберите доставку заново.");
    }
    if (body.expectedTotal !== order.total) {
      return fail(res, 409, "Сумма изменилась. Обновите расчёт доставки перед оплатой.");
    }
    order.status = "pending_payment";
    await saveOrder(order);

    // Возвращаемся на тот же домен, где в localStorage осталась корзина.
    const url = new URL(process.env.SITE_URL);
    if (url.hostname === "turti.ru" && req.headers.host === "www.turti.ru") url.hostname = "www.turti.ru";
    const site = url.origin;
    let payment;
    try {
      payment = await createPayment({
        order,
        returnUrl: `${site}/?order=${order.id}&paid=check`,
      });
      if (!payment.id || !payment.confirmation?.confirmation_url) {
        throw new Error("Не удалось получить ссылку на оплату");
      }
    } catch (error) {
      await markPaymentFailed(order.id);
      throw error;
    }
    order.paymentId = payment.id;
    order.testPayment = payment.test === true;
    order.paymentUrl = payment.confirmation?.confirmation_url;
    await saveOrder(order);

    ok(res, {
      orderId: order.id,
      paymentUrl: order.paymentUrl,
      goods: order.goodsTotal,
      delivery: order.deliveryCost,
      total: order.total,
      deliveryLabel: order.deliveryLabel,
    });
  } catch (e) {
    fail(res, 500, e.message || "Не удалось создать платёж");
  }
}
