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
from werkzeug.serving import make_server
server = make_server("127.0.0.1", 0, create_app({"CWA_API_KEY": ""}))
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

async function checkDownloads(page) {
  for (const id of ["hourly", "png"]) {
    const pending = page.waitForEvent("download");
    await page.locator("#" + id).click();
    const download = await pending;
    const bytes = fs.readFileSync(await download.path());
    if (id === "png") {
      assert.equal(bytes.toString("ascii", 1, 4), "PNG");
      assert.ok(bytes.length > 8000);
    } else {
      const rows = bytes.toString().trim().split("\r\n");
      assert.equal(rows.length, 14);
      assert.equal(rows[1], "0,37.0000");
      assert.equal(rows.at(-1), "12,33.8683");
    }
  }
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
  assert.equal(await page.locator("#end").textContent(), "33.87 °C");
  assert.equal(await page.locator("#crossing").textContent(), "6 h 55 min");
  await chart.press("End");
  assert.equal(await chart.getAttribute("aria-valuenow"), "12");
  await checkDownloads(page);
  await page.locator("#language").selectOption("en");
  await checkFit(page);
  await page.locator("[data-cm='8']").click();
  assert.ok(await page.locator("#stale").isVisible());
  await page.locator("#run").click();
  await page.waitForFunction(() => document.querySelector("#stale").hidden);
  assert.equal(await page.locator("#crossing").textContent(), "Not reached");
  await page.locator("nav a[href='#history']").click();
  await page.waitForSelector(".record");
  assert.equal(await page.locator(".record").count(), 2);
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
  if (width <= 760) await page.locator(".fold").last().click();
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

async function checkWeather(browser, url) {
  // Simulate a configured service without sending coordinates off loopback.
  const page = await browser.newPage({
    geolocation: { latitude: 24, longitude: 121 }, permissions: ["geolocation"],
  });
  page.setDefaultTimeout(5000);
  await page.route(url, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('data-weather="off"', 'data-weather="on"');
    await route.fulfill({ response, body });
  });
  let release;
  let hold;
  await page.route(url + "api/weather", async (route) => {
    assert.deepEqual(route.request().postDataJSON(), { lat: 24, lon: 121 });
    if (hold) await hold;
    await route.fulfill({ json: {
      station: "Test station", temperature_c: 7, wind_ms: 1.2, distance_km: 2.4,
      observed_at: "2025-01-01T01:00:00+08:00",
    } });
  });
  await page.goto(url);
  await page.locator("#locate").click();
  await page.locator("#station").waitFor();
  assert.equal(await page.locator("#place").textContent(), "Test station");
  assert.equal(await page.locator("#wind").textContent(), "1.2 m/s");
  assert.ok(await page.locator("#sample").isHidden());
  hold = new Promise((resolve) => { release = resolve; });
  const pending = page.waitForRequest(url + "api/weather");
  await page.locator("#locate").click();
  await pending;
  await page.locator("input[name=Tenv_C]").fill("-4");
  const done = page.waitForResponse(url + "api/weather");
  release();
  await (await done).finished();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.locator("#temperature").textContent(), "-4 °C");
  assert.ok(await page.locator("#station").isHidden());
  await page.close();
  console.log("Local mock weather and late responses passed");
}

async function main() {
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
    for (const size of [[1440, 920, "desktop"], [390, 844, "mobile"], [320, 680, "compact"], [820, 1050, "tablet"]]) {
      await scenario(browser, `http://127.0.0.1:${port}/`, ...size);
    }
    await checkWeather(browser, `http://127.0.0.1:${port}/`);
  } finally {
    server.kill();
    await browser?.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
