import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../server/router.js";
import { getOrder, listOrders } from "../server/orders.js";

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "turti-test-")), "test.sqlite");
const originalFetch = globalThis.fetch;
beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (/^(KV_|YOOKASSA_|CDEK_|OZON_|POST_|DADATA_|TELEGRAM_|TURTI_MANUAL|FREE_DELIVERY_)/.test(key)) delete process.env[key];
  }
  process.env.SITE_URL = "https://shop.example";
  globalThis.fetch = async url => { throw new Error("Unexpected request to " + url); };
});
afterEach(() => { globalThis.fetch = originalFetch; });

async function post(route, body) {
  let response;
  const req = { url: "/api/" + route, headers: {}, query: {}, method: "POST", body: { ...body } };
  await handleApi(req, {
    setHeader() {},
    end(value) { response = { status: this.statusCode, ...JSON.parse(value) }; },
  });
  return response;
}

const draft = {
  city: "Махачкала", name: "Тест", phone: "+7 (900) 000-00-00", consent: true,
  items: [{ key: "almond|250", qty: 1 }], address: "Тестовая, 1", method: "pickup",
  payMethod: "online", expectedTotal: 490,
};
function connectShop() {
  process.env.YOOKASSA_SHOP_ID = "test";
  process.env.YOOKASSA_SECRET_KEY = "test";
}

test("Без ключей доступны заявки, самовывоз и согласование доставки", async () => {
  const local = await post("delivery", draft);
  assert.equal(local.onlinePayment, false);
  assert.deepEqual(local.options.map(o => o.method), ["turti_manual", "pickup"]);
  const remote = await post("delivery", { ...draft, city: "Москва" });
  assert.deepEqual(remote.options.map(o => o.method), ["post"]);
  assert.equal(remote.options[0].quoteOnRequest, true);
  assert.equal((await post("pay", draft)).code, "PAY_NOT_CONNECTED");
  const result = await post("order", { ...draft, method: "turti_manual", payMethod: "request" });
  assert.equal(result.status, 200);
  assert.equal(result.delivery, null);
  const order = await getOrder(result.orderId);
  assert.equal(order.status, "new");
  assert.equal(order.paid, false);
  assert.equal(order.payMethod, "request");
});

test("При неподтверждённом тарифе и при изменении суммы оплаты нет", async () => {
  connectShop();
  assert.equal((await post("pay", { ...draft, method: "turti_manual" })).status, 409);
  assert.equal((await post("pay", { ...draft, expectedTotal: 489 })).status, 409);
  const postal = { ...draft, method: "post", city: "Москва", postIndex: "101000" };
  assert.equal((await post("pay", postal)).status, 409);
  assert.equal((await post("order", { ...postal, payMethod: "request" })).status, 200);
});

test("Фиксированная цена доставки TURTI включается через окружение", async () => {
  process.env.TURTI_DELIVERY_COST = "200";
  try {
    const result = await post("delivery", draft);
    assert.equal(result.options[0].cost, 200);
    assert.equal(result.options[0].quoteOnRequest, false);
  } finally { delete process.env.TURTI_DELIVERY_COST; }
});

test("Город СДЭК и тариф определяются при ручном вводе", async () => {
  process.env.CDEK_ACCOUNT = "test";
  process.env.CDEK_PASSWORD = "test";
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith("/oauth/token")) return Response.json({ access_token: "mock", expires_in: 3600 });
    if (url.includes("/location/cities")) return Response.json([{ city: "Москва", code: 44 }]);
    assert.equal(JSON.parse(opts.body).to_location.code, 44);
    return Response.json({ total_sum: 452 });
  };
  const result = await post("delivery", { ...draft, city: "Москва" });
  assert.equal(result.cityCode, 44);
  assert.equal(result.options.find(o => o.method === "pvz").cost, 452);
});

test("Пересчёт по индексу, итог чека, уведомления, повтор и проверка отмены", async () => {
  connectShop();
  process.env.POST_FROM_INDEX = "367000";
  const postal = { ...draft, method: "post", city: "Москва", postIndex: "101000", expectedTotal: 821 };
  let payment;
  globalThis.fetch = async (url, opts) => {
    if (url.startsWith("https://tariff.pochta.ru/")) {
      assert.equal(new URL(url).searchParams.get("to"), postal.postIndex);
      return Response.json({ paynds: 33050 });
    }
    if (url.endsWith("/payments")) {
      const body = JSON.parse(opts.body);
      assert.equal(body.amount.value, "821.00");
      assert.equal(body.receipt.customer.phone, "79000000000");
      assert.deepEqual(body.receipt.items.map(i => i.amount.value), ["490.00", "331.00"]);
      assert.equal(body.confirmation.return_url, "https://shop.example/?order=" + body.metadata.orderId + "&paid=check");
      payment = { id: "p1", metadata: body.metadata, amount: body.amount, status: "pending",
        confirmation: { confirmation_url: "https://example.org/pay" } };
    } else assert.ok(url.endsWith("/payments/p1"));
    return Response.json(payment);
  };
  const quote = await post("delivery", postal);
  assert.equal(quote.options[0].cost, 331);
  const result = await post("pay", postal);
  assert.equal(result.paymentUrl, "https://example.org/pay");
  const notify = event => post("pay-webhook", { event, object: { id: "p1" } });
  await notify("payment.canceled");
  assert.equal((await getOrder(result.orderId)).status, "pending_payment");
  payment.status = "succeeded";
  await notify("payment.succeeded");
  await notify("payment.succeeded");
  assert.equal((await getOrder(result.orderId)).paid, true);
  assert.equal((await listOrders()).filter(o => o.id === result.orderId).length, 1);
});
