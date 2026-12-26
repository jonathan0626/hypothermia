/* Exercise an isolated Flask server and disposable Chromium headless shell.
 * No persistent browser profile, real locations or upstream weather requests. */
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const script = `
from app import create_app
from flask import send_from_directory
from werkzeug.serving import make_server
app = create_app({"CWA_API_KEY": ""})
@app.get("/hypothermia/")
@app.get("/hypothermia/<path:filename>")
def pages(filename="index.html"):
    return send_from_directory("dist",filename)
server = make_server("127.0.0.1", 0, app)
print(server.server_port, flush=True)
server.serve_forever()
`;

async function capture(page, name) {
  await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
  await page.screenshot({ path: `build/${name}.png`, animations: "disabled" });
}

async function checkFit(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.equal(overflow, 0, `Horizontal overflow at ${page.viewportSize().width}px`);
}

async function checkReachable(page, selector) {
  const metrics = await page.locator(selector).evaluate(element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const uncovered = [1, height - 1].every(dy =>
      element.contains(document.elementFromPoint(x + width / 2, y + dy)));
    const rect = s => document.querySelector(s).getBoundingClientRect();
    return { y, height, uncovered, dock: rect(".actions").top, plot: rect("#chart").height };
  });
  assert.ok(metrics.height >= 44 && metrics.uncovered,
    `${selector} covered or too small at ${page.viewportSize().width}px ${JSON.stringify(metrics)}`);
}

async function checkTouch(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(6000);
  await page.goto(url);
  const air = page.locator("#Tenv_C");
  const wind = page.locator("#Vwind");
  await page.locator("[aria-controls=Tenv_C][data-adjust='-1']").tap();
  assert.equal(await air.inputValue(), "-9");
  assert.ok(await page.locator("#sample").isHidden());
  await air.fill("-59.5");
  const colder = page.locator("[aria-controls=Tenv_C][data-adjust='-1']");
  await colder.tap();
  assert.equal(await air.inputValue(), "-60");
  assert.ok(await colder.isDisabled());
  await air.fill("-8");
  assert.ok(await colder.isEnabled());
  await wind.fill("0");
  assert.ok(await page.locator("[aria-controls=Vwind][data-adjust='-1']").isDisabled());
  await wind.fill("3");
  await page.locator("#run").tap();
  const svg = page.locator("#chart svg");
  await svg.waitFor();
  const { x, y, width, height } = await svg.boundingBox();
  await page.touchscreen.tap(x + 15, y + height / 2);
  assert.equal(await svg.getAttribute("aria-valuenow"), "0");
  await page.locator("#choices [data-cm='']").tap();
  await page.locator("#custom input").fill("3.5");
  await checkReachable(page, "#run");
  await page.locator("#run").tap();
  await page.waitForFunction(() => document.querySelector("#insulation").textContent === "3.5 cm");
  await page.locator(".edit").tap();
  await air.waitFor();
  assert.equal(await page.locator("#custom input").inputValue(), "3.5");
  await page.locator("#run").tap();
  await svg.waitFor();
  await page.waitForFunction(() => window.scrollY === 0);
  const session = await page.context().newCDPSession(page);
  const touch = (type, dx, dy) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: x + dx, y: y + dy }],
  });
  await touch("touchStart", 36, 86);
  await touch("touchMove", width - 2, 86);
  await touch("touchEnd");
  assert.equal(await svg.getAttribute("aria-valuenow"), "12");
  await touch("touchStart", 42, 125);
  await touch("touchMove", 43, 64);
  await touch("touchEnd");
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await svg.getAttribute("aria-valuenow"), "12");
  await page.close();
  console.log("Touch adjustments, drag direction, result changes and handoff to setup passed");
}

async function checkDownloads(page) {
  for (const id of ["hourly", "png"]) {
    const pending = page.waitForEvent("download");
    await page.locator("#" + id).click();
    const download = await pending;
    const ext = id === "png" ? "png" : "csv";
    assert.equal(download.suggestedFilename(), "hypothermia-12h_air-8C_wind3ms_bag5cm." + ext);
    const bytes = fs.readFileSync(await download.path());
    if (id === "png") {
      assert.equal(bytes.toString("ascii", 1, 4), "PNG");
      assert.ok(bytes.length > 8000);
      if (page.viewportSize().width === 390) fs.writeFileSync("build/mobile-chart.png", bytes);
    } else {
      const rows = bytes.toString().trim().split("\r\n");
      assert.equal(rows[0], "hours,temperature_c");
      assert.equal(rows.length, 14);
      assert.equal(rows[1], "0,37.0000");
      assert.equal(rows.at(-1), "12,33.8683");
    }
  }
}

async function checkComparison(page, name) {
  const choose = page.locator(".record .compare");
  const table = page.locator("#differences");
  await choose.last().click();
  assert.match(await table.textContent(), /Choose a second/);
  await choose.first().click();
  assert.equal(await table.locator("strong").textContent(), "+6.14 °C");
  assert.deepEqual(await table.locator("td").allTextContents(), ["33.868", "40.004", "5", "8"]);
  assert.match(await table.textContent(), /Insulation/);
  await checkFit(page);
  await page.locator("#language").selectOption("zh-TW");
  assert.match(await table.textContent(), /睡袋厚度/);
  await checkFit(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  if (name === "mobile") {
    await checkReachable(page, "#cancel-compare");
    await checkReachable(page, ".record:last-child .danger");
  }
  await capture(page, name + "-compare");
  await page.locator("#language").selectOption("en");
  await choose.last().click();
  await choose.last().click();
  assert.equal(await table.locator("strong").textContent(), "-6.14 °C");
  await page.locator("#cancel-compare").click();
  assert.ok(await page.locator("#comparison").isHidden());
  assert.equal(await page.locator(".compare[aria-pressed=true]").count(), 0);
}

async function scenario(browser, url, width, height, name) {
  const page = await browser.newPage({
    viewport: { width, height }, acceptDownloads: true, deviceScaleFactor: width < 760 ? 2 : 1.5,
  });
  const failures = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") failures.push(msg.text());
  });
  page.on("request", (req) => {
    if (!req.url().startsWith(url) && !req.url().startsWith("blob:")) failures.push(req.url());
  });
  await page.goto(url);
  await page.waitForSelector("#run:not(:disabled)");
  await checkFit(page);
  await capture(page, name);
  if (width <= 760) {
    for (const selector of ["#locate", "[data-cm='5']", "#run"]) await checkReachable(page, selector);
  }
  if (name === "desktop" || name === "mobile") {
    const bounds = await page.locator("#run").boundingBox();
    assert.ok(bounds.y + bounds.height <= height - (width <= 760 ? 64 : 0));
  }
  await page.locator("#run").click();
  const chart = page.locator("#chart svg");
  await chart.waitFor();
  await page.waitForFunction(() => window.scrollY === 0);
  await checkFit(page);
  await capture(page, name + "-result");
  if (width <= 760) {
    await checkReachable(page, ".edit");
    await checkReachable(page, "[data-cm='8']");
  }
  assert.equal(await page.locator("#end").textContent(), "33.87 °C");
  assert.equal(await page.locator("#crossing").textContent(), "6 h 55 min");
  await chart.press("End");
  assert.equal(await chart.getAttribute("aria-valuenow"), "12");
  await checkDownloads(page);
  await page.locator("#language").selectOption("en");
  await checkFit(page);
  await page.locator("[data-cm='8']").click();
  assert.equal(await page.locator("#insulation").textContent(), "5 cm");
  if (width <= 760) await checkReachable(page, "#run");
  assert.ok(await page.locator("#stale").isVisible());
  if (name === "mobile") await checkDownloads(page);
  await page.locator("#run").click();
  await page.waitForFunction(() => document.querySelector("#stale").hidden);
  assert.equal(await page.locator("#crossing").textContent(), "Not reached");
  assert.equal(await page.locator("#insulation").textContent(), "8 cm");
  await checkFit(page);
  await page.locator("nav a[href='#history']").click();
  await page.waitForSelector(".record");
  assert.equal(await page.locator(".record").count(), 2);
  await checkComparison(page, name);
  await page.locator(".record summary").last().click();
  assert.match(await page.locator(".record details").last().textContent(), /6\.92 h/);
  const csv = page.waitForEvent("download");
  await page.locator("#csv").click();
  const lines = fs.readFileSync(await (await csv).path(), "utf8").trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[2].split(",")[4], "0.05");
  await checkFit(page);
  await page.locator(".record").last().locator("button").first().click();
  await page.waitForSelector(".studio");
  assert.equal(await page.locator("#dimension").textContent(), "5 cm");
  await page.locator("[data-cm='']").click();
  await page.locator("input[name=Tbag]").fill("4.2");
  assert.equal(await page.locator("#dimension").textContent(), "4.2 cm");
  await page.locator("#advanced summary").click();
  await checkFit(page);
  await page.locator("input[name=kbag]").fill("0");
  await page.locator("#run").click();
  assert.ok(await page.locator("input[name=kbag][aria-invalid]").isVisible());
  await page.locator("input[name=kbag]").fill("0.06");
  if (width <= 760) {
    await page.locator(".fold").click();
    assert.ok(await page.locator("#personal").isVisible());
  }
  await page.locator("#locate").click();
  assert.match(await page.locator("#toast").textContent(), /not configured/);
  await page.locator("nav a[href='#settings']").click();
  await page.locator("#preferences [name=M]").fill("185");
  await checkFit(page);
  await page.locator("#preferences button.primary").click();
  await page.reload();
  await page.locator("nav a[href='#simulate']").click();
  await page.locator(".studio").waitFor();
  assert.equal(await page.locator("#simulation [name=M]").inputValue(), "185");
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  await checkFit(page);
  await capture(page, name + "-en");
  await page.locator("nav a[href='#settings']").click();
  await page.locator("#reset-preferences").click();
  assert.equal(Number(await page.locator("#preferences [name=M]").inputValue()), 170);
  assert.deepEqual(failures, []);
  await page.close();
  console.log(`${name} (${width} × ${height}) passed`);
}

async function checkHistory(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const first = await context.newPage();
  const second = await context.newPage();
  const history = "#history .record";
  context.setDefaultTimeout(6000);
  try {
    // Reproduce two tabs finishing in the same millisecond with one tab's
    // storage event delayed. Both commits must survive in the CSV and after reload.
    await first.addInitScript(() => {
      window.addEventListener("storage", event => event.stopImmediatePropagation());
    });
    for (const page of [first, second]) {
      await page.clock.setFixedTime(new Date("2026-05-04T12:00:00Z"));
      await page.goto(url);
    }
    await second.locator("#run").click();
    await second.locator("#chart svg").waitFor();
    await first.locator("[data-cm='8']").click();
    await first.locator("#run").click();
    await first.locator("#chart svg").waitFor();
    await first.locator("nav a[href='#history']").click();
    await first.waitForSelector(history);
    assert.equal(await first.locator(history).count(), 2);
    const csv = first.waitForEvent("download");
    await first.locator("#csv").click();
    const rows = fs.readFileSync(await (await csv).path(), "utf8").trim().split("\r\n").slice(1);
    assert.deepEqual(rows.map(line => line.split(",")[4]), ["0.08", "0.05"]);
    await first.reload();
    await first.waitForSelector(history);
    assert.equal(await first.locator(history).count(), 2);

    // A rejected deletion must leave the original row in view so it can be retried.
    await first.evaluate(() => {
      Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
    });
    await first.locator(history + " .danger").first().click();
    await first.locator("#toast").waitFor();
    assert.equal(await first.locator(history).count(), 2);
    await first.reload();
    await first.locator(".record .compare").last().click();
    await first.locator(".record .compare").first().click();
    await first.locator("#differences table").waitFor();
    await first.locator(history + " .danger").first().click();
    await first.waitForFunction(() => document.querySelectorAll(".record").length === 1);
    assert.equal(await first.locator("#differences table").count(), 0);
    assert.equal(await first.locator(".compare[aria-pressed=true]").count(), 1);
    await second.locator("nav a[href='#history']").click();
    await second.waitForFunction(() => document.querySelectorAll(".record").length === 1);
    assert.match(await second.locator(history).textContent(), /5 cm/);
    await checkFit(second);

    // Run two more simulations concurrently in the same browser profile.
    await Promise.all([first, second].map(async (page, i) => {
      await page.locator("nav a[href='#simulate']").click();
      await page.locator(i ? "[data-cm='2']" : "[data-cm='8']").click();
      await page.locator("#run").click();
      await page.locator("#chart svg").waitFor();
    }));
    await first.locator("nav a[href='#history']").click();
    await first.waitForSelector(history);
    await first.reload();
    await first.waitForSelector(history);
    const summaries = await first.locator(history + " div > p").allTextContents();
    assert.equal(summaries.length, 3);
    for (const size of [2, 5, 8]) assert.ok(summaries.some(text => text.endsWith(size + " cm")));

    // Replace the earliest run with an identical simulation at the same time.
    // A stale delete in the tab with delayed storage events must leave it intact.
    await first.locator(".record .compare").last().click();
    await first.locator(".record .compare").first().click();
    assert.equal(await first.locator(".record .compare:disabled").count(), 1);
    await second.locator("nav a[href='#history']").click();
    second.once("dialog", dialog => dialog.accept());
    await second.locator("#clear").click();
    await second.locator("#empty").waitFor();
    await second.locator("nav a[href='#simulate']").click();
    await second.locator("[data-cm='5']").click();
    await second.locator("#run").click();
    await second.locator("#chart svg").waitFor();
    await first.locator(history + " .danger").last().click();
    await first.waitForFunction(() => document.querySelectorAll(".record").length === 1);
    assert.ok(await first.locator("#comparison").isHidden());
    assert.match(await first.locator(history).textContent(), /5 cm/);
  } finally {
    await context.close();
  }
  console.log("Cross-tab history, CSV, reload and failed deletion passed");
}

async function checkPendingRuns(browser, url) {
  const context = await browser.newContext({ acceptDownloads: true });
  context.setDefaultTimeout(6000);
  try {
    const page = await context.newPage();
    const other = await context.newPage();
    await Promise.all([page.goto(url), other.goto(url)]);
    // Hold the real history lock in a second tab until the run is waiting to save.
    const hold = () => other.evaluate(() => new Promise(ready => {
      navigator.locks.request("hypoHistory", () => new Promise(release => {
        window.release = release;
        ready();
      }));
    }));
    const queued = () => other.waitForFunction(async () =>
      (await navigator.locks.query()).pending.some(lock => lock.name === "hypoHistory"));
    const release = () => other.evaluate(async () => {
      window.release();
      // Wait for any writes already in the queue to finish before inspecting storage.
      await navigator.locks.request("hypoHistory", () => {});
    });
    const run = page.locator("#run");
    await hold();
    await run.click();
    await queued();
    await page.locator("[data-cm='8']").click();
    await release();
    assert.equal(await page.evaluate(() => localStorage.getItem("hypoHistory")), null);
    assert.ok(await page.locator("#results").isHidden());

    await hold();
    await run.click();
    await queued();
    await page.locator("nav a[href='#history']").click();
    await page.locator("#empty").waitFor();
    await release();
    assert.equal(await page.evaluate(() => localStorage.getItem("hypoHistory")), null);
    await page.locator("nav a[href='#simulate']").click();

    await hold();
    await run.click();
    await queued();
    await page.locator("[data-cm='2']").click();
    assert.ok(await run.isEnabled());
    await run.click();
    await queued();
    assert.ok(await run.isDisabled());
    await release();
    await page.locator("#chart svg").waitFor();
    assert.equal(await page.locator("#insulation").textContent(), "2 cm");
    await page.locator("nav a[href='#history']").click();
    await page.locator(".record").waitFor();
    const csv = page.waitForEvent("download");
    await page.locator("#csv").click();
    const rows = fs.readFileSync(await (await csv).path(), "utf8").trim().split("\r\n");
    assert.equal(rows.length, 2);
    assert.equal(rows[1].split(",")[4], "0.02");
  } finally {
    await context.close();
  }
  console.log("Superseded runs, lock contention and CSV passed", new URL(url).pathname);
}

async function checkPages(browser, url, width, height) {
  const mobile = width < 760;
  const page = await browser.newPage({
    viewport:{width,height}, isMobile:mobile, hasTouch:mobile, acceptDownloads:true,
    serviceWorkers:"block",
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error=>errors.push(error.message));
  page.on("console", msg=>{ if (msg.type()==="error") errors.push(msg.text()); });
  await page.addInitScript(()=>{
    window.locationRequests = 0;
    Object.defineProperty(navigator, "geolocation", {
      get() { window.locationRequests++; throw new Error("Unexpected geolocation"); }
    });
  });
  await page.route("**/*", route=>{
    const req = route.request();
    if (req.method()==="GET" && req.url().startsWith(url)) return route.continue();
    errors.push("Unexpected request " + req.method() + " " + req.url());
    return route.abort();
  });
  const press = selector => page.locator(selector)[mobile ? "tap" : "click"]();
  await page.goto(url);
  assert.equal(await page.locator("#locate").count(),0);
  assert.ok(await page.locator("#thermal-model").count());
  await checkFit(page);
  await press("#run");
  await page.locator("#chart svg").waitFor();
  assert.equal(await page.locator("#end").textContent(),"33.87 °C");
  assert.equal(await page.locator("#crossing").textContent(),"6 h 55 min");
  await checkDownloads(page);
  await press("nav a[href='#simulate']");
  await page.locator("#Tenv_C").fill("-5");
  await page.locator("#Vwind").fill("0.5");
  await press("[data-cm='8']");
  await press("#run");
  await page.locator("#chart svg").waitFor();
  assert.equal(await page.locator("#insulation").textContent(),"8 cm");
  assert.equal(await page.locator("#temperature").textContent(),"-5 °C");
  assert.equal(await page.locator("#wind").textContent(),"0.5 m/s");
  assert.ok(await page.locator("#sample").isHidden());
  await checkFit(page);
  await press("nav a[href='#history']");
  await page.locator(".record").first().waitFor();
  await page.reload();
  await page.locator(".record").first().waitFor();
  assert.equal(await page.locator(".record").count(),2);
  await press(".record:last-child .compare");
  await press(".record:first-child .compare");
  assert.deepEqual(await page.locator("#differences tr:not(:first-child) td").allTextContents(),
    ["5", "8", "-8", "-5", "3", "0.5"]);
  await checkFit(page);
  await press("#cancel-compare");
  assert.ok(await page.locator("#comparison").isHidden());
  assert.equal(await page.evaluate(()=>window.locationRequests),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("Pages manual runs, local history and downloads passed at "+width+"px");
}

async function checkWeather(browser, url) {
  // Simulate a configured service without sending coordinates off loopback.
  const page = await browser.newPage({
    geolocation: { latitude: 24, longitude: 121 }, permissions: ["geolocation"],
  });
  page.setDefaultTimeout(5000);
  let release;
  let hold;
  let requests = 0;
  await page.route(url + "api/weather", async (route) => {
    requests++;
    assert.deepEqual(route.request().postDataJSON(), { lat: 24, lon: 121 });
    if (hold) await hold;
    await route.fulfill({ json: {
      station: "Test station", temperature_c: 7, wind_ms: 1.2, distance_km: 2.4,
      observed_at: "2025-01-01T01:00:00+08:00",
    } });
  });
  await page.goto(url);
  await page.evaluate(() => { document.body.dataset.weather = "on"; });
  await page.locator("#locate").click();
  await page.locator("#station").waitFor();
  assert.equal(await page.locator("#place").textContent(), "Test station");
  assert.equal(await page.locator("#wind").textContent(), "1.2 m/s");
  assert.ok(await page.locator("#sample").isHidden());
  hold = new Promise((resolve) => { release = resolve; });
  const pending = page.waitForRequest(url + "api/weather");
  await page.locator("#locate").click();
  await pending;
  const aborted = page.waitForEvent("requestfailed", request => request.url() === url + "api/weather");
  await page.locator("input[name=Tenv_C]").fill("-4");
  await aborted;
  release();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.locator("#temperature").textContent(), "-4 °C");
  assert.ok(await page.locator("#station").isHidden());

  // Without AbortSignal.any, post() can only apply its timeout. The late
  // response must still be ignored once a new simulation has started.
  await page.evaluate(() => { AbortSignal.any = undefined; });
  hold = new Promise((resolve) => { release = resolve; });
  const next = page.waitForRequest(url + "api/weather");
  await page.locator("#locate").click();
  await next;
  await page.locator("#run").click();
  await page.locator("#chart svg").waitFor();
  const done = page.waitForResponse(url + "api/weather");
  release();
  await (await done).finished();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.locator("input[name=Tenv_C]").inputValue(), "-4");
  assert.ok(await page.locator("#stale").isHidden());
  await page.locator("nav a[href='#simulate']").click();
  await page.locator("#results").waitFor({ state: "hidden" });

  // A permission prompt can finish after navigation or submission. Ignore its
  // coordinates before sending a request, even if the form is visible again.
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = resolve => {
      window.allowLocation = () => resolve({ coords: { latitude: 24, longitude: 121 } });
    };
  });
  await page.locator("#locate").click();
  await page.locator("nav a[href='#history']").click();
  await page.locator("#history").waitFor();
  await page.locator("nav a[href='#simulate']").click();
  await page.locator("#locate").waitFor();
  assert.ok(await page.locator("#locate").isEnabled());
  await page.evaluate(() => window.allowLocation());
  await page.waitForLoadState("networkidle");
  await page.locator("#locate").click();
  await page.locator("#run").click();
  await page.locator("#chart svg").waitFor();
  await page.evaluate(() => window.allowLocation());
  await page.waitForLoadState("networkidle");
  assert.equal(requests, 3);
  assert.equal(await page.locator("input[name=Tenv_C]").inputValue(), "-4");
  assert.ok(await page.locator("#stale").isHidden());
  assert.ok(await page.locator("#locate").isEnabled());
  await page.close();
  console.log("Local mock weather and late responses passed");
}

async function main() {
  // Pages verifies the downloaded chart before the first Playwright screenshot.
  fs.mkdirSync("build", { recursive: true });
  const python = path.resolve(".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const server = spawn(python, ["-B", "-c", script], {
    windowsHide: true, env: { ...process.env, CWA_API_KEY: "" },
  });
  let browser;
  try {
    server.stderr.on("data", (chunk) => {
      if (!chunk.toString().startsWith("127.")) process.stderr.write(chunk);
    });
    const ready = once(server.stdout, "data");
    const exited = once(server, "exit").then(() => { throw new Error("Flask stopped"); });
    const port = Number((await Promise.race([ready, exited]))[0]);
    assert.ok(port > 0);
    browser = await chromium.launch({ headless: true });
    for (const path of ["/", "/hypothermia/"]) {
      await checkPendingRuns(browser, `http://127.0.0.1:${port}${path}`);
    }
    for (const [w,h] of [[390,844],[1440,920]]) {
      await checkPages(browser,`http://127.0.0.1:${port}/hypothermia/`,w,h);
    }
    await checkHistory(browser, `http://127.0.0.1:${port}/`);
    for (const size of [[1440, 920, "desktop"], [390, 844, "mobile"], [320, 680, "compact"],
      [360, 740, "small"], [430, 932, "large"], [820, 1050, "tablet"]]) {
      await scenario(browser, `http://127.0.0.1:${port}/`, ...size);
    }
    await checkWeather(browser, `http://127.0.0.1:${port}/`);
    await checkTouch(browser, `http://127.0.0.1:${port}/`);
  } finally {
    server.kill();
    await browser?.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
