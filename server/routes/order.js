import { ok, fail, methodNotAllowed, readJson } from "../http.js";
import { checkRateLimit } from "../spam.js";
import { validateAndBuildOrder } from "../validate-order.js";
import { saveOrder } from "../orders.js";
import { notifyTelegram, formatOrderMessage } from "../telegram.js";
import { yookassaConfigured } from "../yookassa.js";
import { hasFinalRate } from "../delivery/engine.js";

export async function handle(req, res) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);

  const rl = await checkRateLimit(req, "order");
  if (!rl.ok) return fail(res, 429, rl.error);

  try {
    const body = await readJson(req);

    const built = await validateAndBuildOrder(body);
    if (!built.ok) return fail(res, 400, built.error, built);
    if (body.payMethod === "online" && yookassaConfigured() && hasFinalRate(built.option)) {
      return fail(res, 400, "Для оплаты на сайте используйте кнопку «Оплатить заказ».", {
        code: "USE_PAY_ENDPOINT",
      });
    }

    const order = built.order;
    if (order.payMethod === "online") {
      order.payMethod = "request";
      order.status = "new";
    }
    await saveOrder(order);
    await notifyTelegram(formatOrderMessage(order));

    ok(res, {
      orderId: order.id,
      goods: order.goodsTotal,
      delivery: order.deliveryCost,
      codFee: order.codFee,
      total: order.total,
      deliveryLabel: order.deliveryLabel,
      deliveryEstimated: order.deliveryEstimated,
      deliveryQuoteOnRequest: order.deliveryQuoteOnRequest,
      paid: order.paid,
    });
  } catch (e) {
    fail(res, 500, e.message || "Не удалось оформить заказ");
  }
}
