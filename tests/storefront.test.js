/** @jest-environment node */
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require(require.resolve("jsdom", { paths: [require.resolve("jest-environment-jsdom")] }));

const read = name => fs.readFileSync(path.resolve(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");
const lang = read("i18n.js");
let win;
const byId = id => win.document.getElementById(id);

// Проверяем настоящую разметку с локальными данными, без записи заказов и сетевых запросов.
async function start({ blockedStorage = false, client = null, directions = false } = {}) {
  win = new JSDOM(html, {
    url: "https://example.test/",
    runScripts: "outside-only",
    pretendToBeVisual: true
  }).window;
  win.matchMedia = () => ({ matches: false, addEventListener() {} });
  win.scrollTo = jest.fn();
  win.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ city: "Atyrau" }) }));
  win.open = jest.fn();
  win.HTMLMediaElement.prototype.play = jest.fn(async () => {});
  win.HTMLMediaElement.prototype.load = jest.fn();
  win.console.warn = jest.fn();
  if (client) win.supabase = { createClient: () => client };
  if (directions) win.ENV = {LOCATION_IQ_KEY: "test"};
  if (blockedStorage) {
    for (const key of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(win, key, { get() { throw new Error("Хранилище отключено"); } });
    }
  } else {
    win.localStorage.setItem("nazcake_cart", '{"items":null}');
  }
  win.eval(lang);
  win.eval(app + '\nwindow.shop = {addToCart, products, generatePickupTimeSlots, parseLocalDate, toInputDateValue};');
  await new Promise(resolve => win.addEventListener("load", resolve, {once: true}));
  await new Promise(resolve => setImmediate(resolve));
}

afterEach(() => win?.close());

test("карта не перехватывает прокрутку при наведении и фокусе", async () => {
  await start();
  const enable = jest.fn();
  const map = {scrollWheelZoom: {enable}, invalidateSize() {}};
  const marker = {bindPopup: jest.fn().mockReturnThis(), openPopup() {}};
  win.L = {
    Browser: {touch: true},
    map: jest.fn(() => map),
    control: {zoom: () => ({addTo() {}})},
    tileLayer: () => ({addTo: () => ({on() {}})}),
    divIcon() {},
    marker: jest.fn(() => ({addTo: () => marker}))
  };
  const el = byId("contacts-map");
  win.initContactsMap(el);
  expect(win.L.map).toHaveBeenCalledWith(el, expect.objectContaining({
    scrollWheelZoom: false, dragging: false, touchZoom: false
  }));
  for (const type of ["mouseenter", "focusin"]) el.dispatchEvent(new win.Event(type));
  expect(enable).not.toHaveBeenCalled();
  const point = [47.1265171, 51.9386633];
  const url = "https://2gis.kz/geo/51.9386633,47.1265171";
  expect(win.L.map.mock.calls[0][1].center).toEqual(point);
  expect(win.L.marker.mock.calls[0][0]).toEqual(point);
  const links = win.document.querySelectorAll("a.btn-dgis:not(.reviews-cta)");
  expect(Array.from(links, link => link.href)).toEqual([url, url]);
  for (const [lang, street] of [["ru", "Таумана Амандосова, 19"], ["kk", "Тауман Амандосов көшесі, 19"]]) {
    win.i18n.setLanguage(lang);
    const popup = marker.bindPopup.mock.calls.at(-1)[0];
    expect(popup).toContain(street);
    expect(popup).toContain(url);
    for (const el of win.document.querySelectorAll('[data-i18n="contacts_val_address"], .ig-bio-address')) {
      expect(el.textContent).toContain(street);
    }
  }
});

test("кофе стоит после новинок и до появления меню не предлагает оформить заказ", async () => {
  await start();
  const tabs = win.document.querySelectorAll(".catalog-tabs .tab-btn");
  expect(Array.from(tabs).slice(0,3).map(t => t.dataset.category)).toEqual(["new","coffee","bakery"]);
  tabs[1].click();
  expect(tabs[1].classList.contains("active")).toBe(true);
  const coffee = byId("cat-group-coffee");
  expect(coffee.textContent).toContain("чашку кофе");
  expect(coffee.querySelector(".product-card, .category-group-count, button")).toBeNull();
  win.i18n.setLanguage("kk");
  expect(byId("cat-group-coffee").textContent).toContain("Бір кесе");
});

test("доставка по дорогам и запасной расчёт используют новую точку", async () => {
  await start({directions: true});
  const requests = [];
  win.fetch = jest.fn(async url => {
    if (url.includes("/directions/")) {
      requests.push(url.split("?")[0]);
      return {ok: requests.length === 1, json: async () => ({code: "Ok", routes: [{distance: 4200, duration: 720}]})};
    }
    return {ok: true, json: async () => [{lat: "47.1265171", lon: "51.9386633"}]};
  });
  byId("delivery-address").value = "Таумана Амандосова 19";
  byId("calc-delivery-btn").click();
  await new Promise(resolve => setImmediate(resolve));
  expect(requests[0]).toContain("/driving/51.9386633,47.1265171;");
  expect(byId("result-distance").textContent).toBe("4.2 км");
  byId("calc-delivery-btn").click();
  await new Promise(resolve => setImmediate(resolve));
  expect(byId("result-distance").textContent).toBe("0.0 км");
});

test("переход к дальнему разделу учитывает закреплённую ленту и не прокручивает страницу дважды", async () => {
  await start();
  const tabs = win.document.querySelector(".catalog-tabs");
  const button = tabs.querySelector('[data-category="cakes"]');
  const cakes = byId("cat-group-cakes");
  tabs.style.top = "80px";
  Object.defineProperties(tabs, {
    offsetHeight: {value: 64}, scrollWidth: {value: 1200}, clientWidth: {value: 360}
  });
  Object.defineProperties(button, {offsetLeft: {value: 820}, offsetWidth: {value: 80}});
  cakes.getBoundingClientRect = () => ({top: 8000});
  button.scrollIntoView = jest.fn();
  button.click();
  expect(button.scrollIntoView).not.toHaveBeenCalled();
  expect(tabs.scrollLeft).toBe(680);
  expect(win.scrollTo).toHaveBeenCalledTimes(1);
  expect(win.scrollTo).toHaveBeenCalledWith({top: 7844, behavior: "instant"});
  expect(button.classList.contains("active")).toBe(true);
});

test("при закрытии карточки сохраняется позиция в длинном каталоге", async () => {
  await start();
  win.scrollY = 13700;
  byId("catalog-grid").querySelector(".btn-preview").click();
  expect(win.document.body.classList.contains("modal-open")).toBe(true);
  byId("close-preview-btn").click();
  expect(win.document.body.classList.contains("modal-open")).toBe(false);
  expect(win.scrollTo).toHaveBeenLastCalledWith({top: 13700, behavior: "instant"});
});

test("при смене раздела вручную подсветка не двигает страницу", async () => {
  await start();
  let onSection;
  win.IntersectionObserver = class {
    constructor(callback) { onSection = callback; }
    observe() {}
  };
  win.setupCatalogScrollSpy();
  const cakes = byId("cat-group-cakes");
  onSection([{target: cakes, isIntersecting: true, intersectionRatio: 0.001}]);
  expect(win.document.querySelector(".catalog-tabs .active").dataset.category).toBe("cakes");
  expect(win.scrollTo).not.toHaveBeenCalled();
});

function fillOrder() {
  const product = win.shop.products.find(p => p.inStock !== false && p.stock !== 0);
  win.shop.addToCart(product, 1);
  byId("checkout-name").value = "Тест";
  byId("checkout-phone").value = "+7 000 000 00 00";
  byId("checkout-pickup-time").selectedIndex = 1;
  expect(byId("checkout-pickup-time").value).toBeTruthy();
  byId("checkout-form").dispatchEvent(new win.Event("submit", { cancelable: true }));
}

test("блокировка WhatsApp оставляет корзину, поля и возможность повтора", async () => {
  await start();
  expect(byId("catalog-grid").querySelectorAll(".product-card").length).toBeGreaterThan(20);
  win.open.mockReturnValue(null);
  fillOrder();
  expect(win.open).toHaveBeenCalledTimes(1);
  expect(byId("checkout-submit-btn").disabled).toBe(false);
  expect(byId("checkout-name").value).toBe("Тест");
  expect(byId("site-dialog-message").textContent).toContain("WhatsApp");
  expect(JSON.parse(win.localStorage.getItem("nazcake_cart"))).toHaveLength(1);
  expect(win.localStorage.getItem("nazcake_orders_history")).toBeNull();
  byId("site-dialog-ok").click();
  win.open.mockReturnValue({});
  byId("checkout-form").dispatchEvent(new win.Event("submit", {cancelable:true}));
  expect(JSON.parse(win.localStorage.getItem("nazcake_orders_history"))).toHaveLength(1);
  expect(JSON.parse(win.localStorage.getItem("nazcake_cart"))).toEqual([]);
  expect(byId("checkout-pickup-date").value).toBeTruthy();
});

test("оформление и смена языка работают при запрете хранения данных", async () => {
  await start({blockedStorage:true});
  win.i18n.setLanguage("kk");
  win.open.mockReturnValue({});
  fillOrder();
  const url = new URL(win.open.mock.calls[0][0]);
  expect(url.host).toBe("wa.me");
  expect(url.searchParams.get("text")).toContain("Тест");
  expect(byId("success-modal").classList.contains("open")).toBe(true);
  expect(byId("success-modal").textContent).toContain("Жіберу");
});

test("невозможные и прошедшие даты, а также даты за пределами двух недель недоступны", async () => {
  await start();
  const { generatePickupTimeSlots, parseLocalDate, toInputDateValue } = win.shop;
  expect(parseLocalDate("2026-02-30")).toBeNull();
  for (const days of [-1, 15]) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    expect(generatePickupTimeSlots(toInputDateValue(date))).toEqual([]);
  }
});

test("пока сервер отвечает, форма уже работает, а каталог после ответа создаётся один раз", async () => {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const client = {
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnValue(response)
  };
  await start({ client });
  const grid = byId("catalog-grid");
  expect(byId("checkout-pickup-date").value).toBeTruthy();
  const append = jest.spyOn(grid, "appendChild");
  finish({ data: [{ ...win.shop.products[0], in_stock: true }], error: null });
  await new Promise(resolve => setImmediate(resolve));
  expect(grid.children.length).toBeGreaterThan(0);
  expect(append).toHaveBeenCalledTimes(grid.children.length);
});
