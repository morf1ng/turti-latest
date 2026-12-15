// Условия и контакт берём из раздела для кофеен и общей витрины.
function initCafes(products, photos, money, phone) {
  const root = document.getElementById("screen-cafes");
  const get = id => document.getElementById("cafe-" + id);
  const amounts = new Map();
  const minimum = 5;
  const discount = 100;
  const price = id => products[id].prices[1000] - discount;
  const grid = get("product-grid");
  const form = get("order-form");
  const status = get("order-status");
  const note = status.textContent;

  function render() {
    let weight = 0, total = 0;
    const items = [];
    for (const [id, kg] of amounts) {
      weight += kg;
      total += kg * price(id);
      items.push(`<div class="cafe-line"><span>${products[id].name} · ${money(kg * price(id))}</span>
        <div class="cafe-quantity">
          <button type="button" data-less="${id}" aria-label="Уменьшить количество или убрать ${products[id].name}">${kg === minimum ? "×" : "−"}</button>
          <strong>${kg} кг</strong>
          <button type="button" data-more="${id}" aria-label="Добавить килограмм ${products[id].name}">+</button>
        </div></div>`);
    }
    get("order-items").innerHTML = items.join("");
    get("rate").textContent = weight + " кг";
    get("total").textContent = money(total);
    get("savings").textContent = "Скидка " + money(discount * weight);
    get("savings").hidden = !weight;
    get("selection-count").textContent = weight ? "В заказе " + weight + " кг" : "Соберите свой заказ";
    get("selection-total").textContent = weight ? money(total) : "Выбирайте любые вкусы";
    get("selection-link").hidden = !weight;
    get("order-empty").hidden = Boolean(weight);
    status.textContent = note;
    for (const button of grid.querySelectorAll("[data-add]")) {
      const kg = amounts.get(button.dataset.add);
      button.textContent = kg ? `Убрать · ${kg} кг` : `+ ${minimum} кг`;
      button.setAttribute("aria-pressed", String(Boolean(kg)));
    }
  }

  for (const [id, product] of Object.entries(products)) {
    const card = document.createElement("article");
    card.className = "cafe-product";
    card.dataset.group = product.group;
    const src = photos[id]?.[1000] || photos[id]?.[250];
    if (src) {
      const img = new Image();
      img.loading = "lazy";
      img.alt = product.name + (photos[id][1000] ? ", 1 кг" : ", 250 г");
      img.src = src;
      card.append(img);
    }
    card.insertAdjacentHTML("beforeend", `<h3>${product.name}</h3>
      <strong>${money(price(id))}/кг</strong><button type="button" data-add="${id}"></button>`);
    grid.append(card);
  }
  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const {filter, add, more, less} = button.dataset;
    if (filter) {
      for (const choice of root.querySelectorAll("[data-filter]")) {
        choice.setAttribute("aria-pressed", String(choice === button));
      }
      for (const card of grid.children) card.hidden = filter !== "all" && filter !== card.dataset.group;
      return;
    }
    const id = add || more || less;
    if (!id) return;
    const current = amounts.get(id) || 0;
    const next = add ? (current ? 0 : minimum) : current + (more ? 1 : -1);
    if (next < minimum) amounts.delete(id);
    else amounts.set(id, next);
    render();
    if (!add) root.querySelector(`[data-${more ? "more" : "less"}="${id}"]`)?.focus({preventScroll:true});
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!amounts.size) {
      status.textContent = "Сначала выберите вкус в каталоге.";
      return;
    }
    const data = new FormData(form);
    const lines = Array.from(amounts, ([id, kg]) =>
      `${products[id].name} · ${kg} кг × ${money(price(id))} = ${money(kg * price(id))}`);
    const message = ["Здравствуйте! Заказ для кофейни", ...lines,
      "Итого без доставки " + get("total").textContent,
      data.get("name"), data.get("city"), data.get("address")].filter(Boolean).join("\n");
    window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(message), "_blank", "noopener,noreferrer");
  });
  render();
}
