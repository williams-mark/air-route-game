// Playwright e2e smoke suite (plain node runner; uses the pre-installed `playwright`, no new dependencies).
// Usage: pnpm --filter @arg/app e2e [-- --url http://host:port/]   (starts vite itself unless --url is given)
// --skin model|hall|classic picks the look (default model). --only <text> runs just the checks whose name contains the text.
// Exit code 0 only if every check passes. Screenshots go to packages/app/screenshots/qa/ (git-ignored).
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require(require.resolve("playwright", { paths: [process.cwd(), "/usr/lib/node_modules", "/usr/local/lib/node_modules", process.env.NODE_PATH ?? "", `${process.env.HOME}/.npm-global/lib/node_modules`, "/home/claude/.npm-global/lib/node_modules"] }))); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "screenshots", "qa");
mkdirSync(outDir, { recursive: true });
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const themes = ["light"]; // light only: the owner removed dark mode (16 Dec 2026); results keep the [light] label
const PORT = 5198;
const base = flag("url") ?? `http://localhost:${PORT}/`;
const SKIN = flag("skin") ?? "model"; // model (default look), hall or classic
const QUERY = `nostart=1&seed=2015&skin=${SKIN}`;

let server = null;
if (!flag("url")) {
  server = spawn(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "--port", String(PORT), "--strictPort"], { cwd: root, stdio: "pipe" });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("vite did not start")), 30000);
    server.stdout.on("data", (d) => { if (String(d).includes("Local")) { clearTimeout(t); res(); } });
    server.on("exit", (c) => rej(new Error("vite exited " + c)));
  });
}

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"],
});

const results = [];
const t00 = Date.now();
async function check(theme, name, fn) {
  if (flag("only") && !name.toLowerCase().includes(flag("only").toLowerCase())) return;
  const t0 = Date.now();
  try { await fn(); results.push({ theme, name, ok: true, ms: Date.now() - t0 }); console.log(`  ok   [${theme}] ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); }
  catch (e) { results.push({ theme, name, ok: false, ms: Date.now() - t0, err: String(e.message ?? e).split("\n")[0] }); console.log(`  FAIL [${theme}] ${name}: ${String(e.message ?? e).split("\n")[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Parse the top-bar date ("Thu 1 Jan 2015") into days since 2015-01-01. */
async function simDay(page) {
  const txt = (await page.locator(".stat", { hasText: "Date" }).locator(".v").textContent() ?? "").trim(); // textContent: the departure-hall skin draws the date as split-flap tiles
  const m = txt.match(/(\d+) (\w{3}) (\d{4})/);
  assert(m, `unparseable date "${txt}"`);
  return Math.round((Date.UTC(+m[3], MONTHS.indexOf(m[2]), +m[1]) - Date.UTC(2015, 0, 1)) / 86400000);
}
const speedPressed = (page) => page.locator(".speed-btn[aria-pressed=true]").first().getAttribute("aria-label");

async function newPage(theme, extra = "") {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  await page.addInitScript(() => { try { localStorage.clear(); } catch {} });
  await page.goto(`${base}?${QUERY}&paused=1${extra}`);
  await page.waitForFunction(() => window.__argMap && window.__argMap.loaded(), null, { timeout: 30000 });
  await page.waitForTimeout(800);
  return { page, problems };
}

/** Drive the AircraftPicker tile browser: manufacturer tile, family tile, variant tile. */
async function pickType(scope, man, fam, variant) {
  const tg = scope.locator(".ap-toggle");
  if ((await tg.getAttribute("aria-expanded")) !== "true") await tg.click();
  await scope.locator(".ap-man", { hasText: man }).first().click();
  await scope.locator(".ap-fam", { hasText: fam }).first().click();
  await scope.locator(".ap-var", { hasText: variant }).first().click();
}
const shot = (page, theme, name) => page.screenshot({ path: path.join(outDir, `qa-${theme}-${name}.png`) });
const nav = (page, label) => page.getByRole("button", { name: label, exact: true }).click();
const heading = (page, text) => page.getByRole("heading", { level: 1, name: text }).waitFor({ timeout: 8000 });

for (const theme of themes) {
  console.log(`\n== theme ${theme} ==`);
  const { page, problems } = await newPage(theme);

  await check(theme, "boots in the light theme with the top bar visible", async () => {
    const t = await page.evaluate(() => document.documentElement.dataset.theme);
    assert(t === "light", `data-theme is ${t}`);
    await page.locator(".topbar .brand strong").waitFor();
    assert(/Skybridge/.test(await page.locator(".brand").innerText()), "airline name missing");
    assert((await simDay(page)) === 0, "game should start paused at day 0");
    await shot(page, theme, "map");
  });

  await check(theme, "every view renders its key text", async () => {
    const views = [["Routes", "Routes", /routes/i], ["Fleet", "Fleet", /Your aircraft|Fleet/i], ["Orders / Offers", "Orders / Offers", /new order/i], ["Finance", "Finance", /Finance/i],
      ["Settings", "Settings", /UI scale/i], ["Cabin designer", "Cabin designer", /./]];
    for (const [btn, h1, body] of views) {
      await nav(page, btn);
      await heading(page, h1);
      const txt = await page.locator("main.view").innerText();
      assert(body.test(txt), `${btn}: expected ${body} in view text`);
      await shot(page, theme, `view-${btn.toLowerCase().replace(/\W+/g, "-")}`);
    }
    await nav(page, "Routes"); assert(/LAX.SFO/.test(await page.locator("main.view").innerText()), "starting route LAX-SFO missing in Routes");
    await nav(page, "Fleet"); assert(/B737-800/.test(await page.locator("main.view").innerText()), "starting fleet missing in Fleet");
    await nav(page, "Settings"); assert(await page.locator("#s-skin").count() === 0, "Settings should not offer a Look choice (model only since 21 Dec 2026)");
    await nav(page, "Map");
    await page.locator(".dock").waitFor();
  });

  await check(theme, "Orders: Offers tab opens", async () => {
    await nav(page, "Orders / Offers");
    await page.getByRole("tab", { name: /Offers/ }).click();
    await page.locator("#panel-offers").waitFor();
    assert(/offers/i.test(await page.locator("#panel-offers").innerText()), "offers panel empty");
    await shot(page, theme, "offers-tab");
    await page.getByRole("tab", { name: "Orders" }).click();
    await nav(page, "Map");
  });

  await check(theme, "Hubs and Fare policy: toolbar order, palette, shortcuts, panels, 1280x720 screenshots", async () => {
    const labels = await page.locator(".toolbar .tool-btn").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    const fi = labels.indexOf("Fleet");
    assert(labels[fi + 1] === "Hubs" && labels[fi + 2] === "Fare policy", `Hubs/Fare policy not next to Fleet: ${labels.join(",")}`);
    await page.setViewportSize({ width: 1280, height: 720 });
    // Only the home hub is owned at the start: unlock SFO (Hubs view, $50M), then base one aircraft there.
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ timeout: 4000 });
    await page.keyboard.type("Go to Hubs");
    await page.keyboard.press("Enter");
    await heading(page, "Hubs");
    // "Open a hub or outstation" is the searchable airport field (it was a 1,000-entry select): type the code, Enter, then unlock.
    await page.getByRole("combobox", { name: "Open a hub or outstation" }).fill("sfo");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /Unlock hub for/ }).click();
    await page.waitForTimeout(200);
    await page.locator(".toast-x").evaluateAll((els) => els.forEach((e) => e.click()));
    await nav(page, "Fleet");
    await page.locator(".fleet-type-toggle").first().click();
    const sel = page.locator('select[aria-label^="Hub for"]:not([disabled])').first();
    await sel.waitFor({ timeout: 5000 });
    assert((await sel.locator("option").allInnerTexts()).join(",") === "LAX,SFO", "hub select should list only owned hubs");
    await sel.selectOption("SFO");
    // Hubs via palette
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ timeout: 4000 });
    await page.keyboard.type("Go to Hubs");
    await page.keyboard.press("Enter");
    await heading(page, "Hubs");
    const hubsTxt = await page.locator("main.view").innerText();
    assert(/Home hub\s*LAX/.test(hubsTxt), "home hub note missing");
    await page.locator('section[aria-label="Hub SFO"]').waitFor({ timeout: 5000 });
    assert(await page.locator('section[aria-label="Hub LAX"]').count() === 1, "home hub card missing from Hubs");
    assert(await page.getByLabel("Terminal at LAX").count() === 1, "home hub terminal selector missing");
    assert(await page.locator('section[aria-label="Hub LAX"] .hubs-term.yours').count() === 1, "home hub schematic should highlight the current terminal");
    const card = await page.locator('section[aria-label="Hub SFO"]').innerText();
    assert(/Estimate/.test(card) && /estimates/i.test(card), "SFO terminal fee tiers should be flagged as estimates");
    assert(/Available/.test(card) && /All airlines/.test(card), "congestion numbers missing");
    await page.locator(".toast-x").evaluateAll((els) => els.forEach((e) => e.click()));
    await page.waitForTimeout(150);
    await shot(page, theme, "hubs-1280x720");
    // Move terminal: select another terminal, review, confirm
    const tsel = page.getByLabel("Terminal at SFO");
    const opts = await tsel.locator("option").allInnerTexts();
    const other = opts.find((o) => !/current/.test(o));
    await tsel.selectOption({ label: other });
    const sfoCard = page.locator('section[aria-label="Hub SFO"]');
    assert(/a week|no change/.test(await sfoCard.locator(".hubs-delta").innerText()), "fee difference not shown");
    await sfoCard.getByRole("button", { name: "Review move" }).click();
    await page.getByRole("dialog").waitFor({ timeout: 3000 });
    await shot(page, theme, "hubs-move-dialog");
    await page.getByRole("button", { name: "Move slots" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached", timeout: 3000 });
    assert(new RegExp(`${other.replace(/[()]/g, ".")}`.split(" ")[0]).test(await page.locator('section[aria-label="Hub SFO"] tr.yours').innerText()), "terminal did not change");
    // Fare policy via shortcut
    await page.keyboard.press("Alt+=");
    await heading(page, "Fare policy");
    await page.getByRole("button", { name: "New policy" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Fill the seats");
    await page.getByLabel("Target load factor percent").fill("85");
    await page.getByLabel("Connection markdown percent").fill("12");
    assert(/Average markdown in price for connecting fares/.test(await page.locator(".fp-form").innerText()), "markdown hint missing");
    await page.getByRole("radio", { name: /Categories/ }).check();
    await page.getByRole("checkbox", { name: "Domestic" }).check();
    await page.locator(".toast-x").evaluateAll((els) => els.forEach((e) => e.click()));
    await page.waitForTimeout(150);
    await shot(page, theme, "farepolicy-editor-1280x720");
    await page.getByRole("button", { name: "Add policy" }).click();
    await page.locator(".fp-list li", { hasText: "Fill the seats" }).waitFor({ timeout: 3000 });
    const fp = await page.locator("main.view").innerText();
    assert(/Target 85%/.test(fp) && /Connections −12%/.test(fp), "policy summary wrong");
    assert(/85%/.test(await page.locator(".fp-table").innerText()), "preview should show the 85% target on a covered route");
    await page.locator(".fp-pick").first().click();
    await page.locator(".toast-x").evaluateAll((els) => els.forEach((e) => e.click()));
    await page.waitForTimeout(150);
    await shot(page, theme, "farepolicy-1280x720");
    // Second policy, then reorder and delete
    await page.getByRole("button", { name: "New policy" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Second");
    await page.getByRole("button", { name: "Add policy" }).click();
    await page.locator(".fp-list li", { hasText: "Second" }).waitFor();
    await page.getByRole("button", { name: "Move Second up" }).click();
    assert(/^Second/.test(await page.locator(".fp-list li").first().innerText()), "reorder failed");
    await page.getByRole("button", { name: "Delete Second" }).click();
    await page.getByRole("button", { name: "Delete policy" }).click();
    await page.waitForTimeout(200);
    assert((await page.locator(".fp-list li").count()) === 1, "delete failed");
    await page.setViewportSize({ width: 1440, height: 900 });
    await nav(page, "Map");
  });

  await check(theme, "dark mode is gone: no toggle, no Settings row, no palette command, old choices ignored", async () => {
    assert((await page.getByRole("button", { name: /Switch to (light|dark) theme/ }).count()) === 0, "a theme toggle is still in the top bar");
    await nav(page, "Settings");
    assert((await page.locator("#s-theme").count()) === 0, "Settings still has a Theme row");
    await nav(page, "Map");
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ timeout: 4000 });
    await page.locator(".palette-input").fill("theme");
    assert(!/dark/i.test(await page.locator(".palette-list").innerText()), "the palette still offers a theme toggle");
    await page.keyboard.press("Escape");
    // A player who chose dark before keeps a stored "arg-theme"; a stale ?theme=dark link must not bring it back either.
    const old = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await old.addInitScript(() => { try { localStorage.setItem("arg-theme", "dark"); } catch {} });
    await old.goto(`${base}?${QUERY}&theme=dark&paused=1`);
    await old.locator(".topbar").waitFor();
    const t = await old.evaluate(() => ({ t: document.documentElement.dataset.theme, bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() }));
    const fresh = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
    assert(t.t === "light" && t.bg === fresh, `stored or linked dark theme still applies: ${JSON.stringify(t)} vs ${fresh}`);
    await old.close();
  });

  await check(theme, "command palette and shortcuts overlay open and close", async () => {
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ timeout: 4000 });
    await page.keyboard.type("fleet");
    await page.waitForTimeout(200);
    await shot(page, theme, "palette");
    await page.keyboard.press("Enter");
    await heading(page, "Fleet");
    await page.keyboard.press("Control+k");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ state: "detached", timeout: 3000 });
    await nav(page, "Map");
    await page.keyboard.press("?");
    await page.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor({ timeout: 4000 });
    await shot(page, theme, "shortcuts");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor({ state: "detached", timeout: 3000 });
  });

  await check(theme, "Space pauses and resumes; speed keys 1-5 set the speed", async () => {
    await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press("2");
    assert((await speedPressed(page)) === "Speed 2", "key 2 did not select speed 2");
    const d0 = await simDay(page);
    // Speed 2 is half a game day per second (halved 20 Nov 2026): wait long enough for at least one day to pass.
    await page.waitForTimeout(4500);
    assert((await simDay(page)) > d0, "date did not advance while running");
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
    assert((await page.getByRole("button", { name: "Resume" }).count()) === 1, "Resume button not shown after Space");
    const d1 = await simDay(page);
    await page.waitForTimeout(1500);
    assert((await simDay(page)) === d1, "date advanced while paused");
    await page.keyboard.press("Space");
    await page.waitForTimeout(4500);
    assert((await simDay(page)) > d1, "date did not advance after resume");
    await page.keyboard.press("Space");
  });

  await check(theme, "route sandbox: create SFO-SAN route and see it in Routes", async () => {
    // SFO has no block hours until an aircraft is based there: move one B737-800 to SFO from the Fleet type table.
    await nav(page, "Fleet");
    await page.locator('button[aria-controls^="fleet-type-"]').filter({ hasText: "737-800" }).first().click();
    await page.locator('select[aria-label^="Hub for N"]:not([disabled])').first().selectOption("SFO");
    await page.waitForTimeout(300);
    await nav(page, "Map");
    await page.keyboard.press("n");
    await page.getByRole("combobox", { name: "From" }).waitFor({ timeout: 5000 });
    await page.getByRole("combobox", { name: "From" }).fill("sfo");
    await page.keyboard.press("Enter");
    await page.getByRole("combobox", { name: "To" }).fill("san");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(800);
    await shot(page, theme, "route-sandbox");
    // New routes default to the category the type's aircraft are in (new games start with size-class categories).
    const flyWith = await page.locator("#rc-cat option:checked").innerText();
    assert(flyWith === "Narrowbody", `route creator should default to the Narrowbody category, got "${flyWith}"`);
    await page.getByRole("button", { name: "Open route" }).click();
    await page.waitForTimeout(800);
    await shot(page, theme, "route-opened");
    await page.getByRole("button", { name: "Close route inspector" }).click({ timeout: 1500 }).catch(() => {});
    await nav(page, "Routes");
    await heading(page, "Routes");
    const txt = await page.locator("main.view").innerText();
    assert(/SFO.SAN|SAN.SFO/.test(txt), `new route not listed in Routes. Text: ${txt.slice(0, 300)}`);
  });

  await check(theme, "duplicate route is blocked with a visible reason", async () => {
    await nav(page, "Map");
    await page.keyboard.press("n");
    await page.getByRole("combobox", { name: "From" }).fill("lax");
    await page.keyboard.press("Enter");
    await page.getByRole("combobox", { name: "To" }).fill("sfo");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(600);
    // The pair is already flown: Open route is disabled up front and the reason is on screen (it used to be clickable and fail with a toast).
    assert(await page.getByRole("button", { name: "Open route" }).isDisabled(), "Open route should be disabled for an existing pair");
    // The reason is now a way out: "You fly LAX–SFO: open it" closes the draft and opens the flown route.
    const open = page.locator(".rc-existing");
    const dupText = await open.innerText().catch(() => "");
    assert(/you fly lax.sfo/i.test(dupText), `duplicate reason not shown. Text: ${dupText.slice(0, 200)}`);
    await shot(page, theme, "route-duplicate");
    await open.click();
    await page.waitForTimeout(400);
    assert(!(await page.locator(".route-panel.sandbox").count()), "the draft should close after opening the flown route");
    await page.keyboard.press("Escape");
  });

  await check(theme, "route creator: profit bars agree with the headline (no all-red chart beside a profit)", async () => {
    await nav(page, "Map");
    await page.keyboard.press("n");
    await page.getByRole("combobox", { name: "From" }).fill("lax");
    await page.keyboard.press("Enter");
    await page.getByRole("combobox", { name: "To" }).fill("sjc");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1200);
    const head = await page.locator(".rc-profit .big").getAttribute("class");
    const freq = Number(await page.locator('.rc-chart .mark-current title').textContent().then((t) => t.match(/(\d+)/)?.[1]).catch(() => 0));
    const tones = await page.locator(".rc-chart rect[data-freq]").evaluateAll((rs) => rs.map((r) => ({ f: Number(r.getAttribute("data-freq")), c: r.getAttribute("class") })));
    assert(tones.length > 0, "frequency chart has no bars");
    if (/\bpos\b/.test(head ?? "")) assert(tones.some((t) => /bar-pos/.test(t.c)), `headline is a profit but every bar is red: ${JSON.stringify(tones)}`);
    const atFreq = tones.find((t) => t.f === freq);
    if (atFreq && /\b(pos|neg)\b/.test(head ?? "")) {
      const want = /\bpos\b/.test(head) ? "bar-pos" : "bar-neg";
      assert(atFreq.c.includes(want), `bar at ${freq}/wk is "${atFreq.c}" but the headline is "${head}"`);
    }
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Cancel|Close/ }).first().click({ timeout: 1500 }).catch(() => {});
  });

  await check(theme, "route creator: hub callout unlocks a hub, moves an idle aircraft there, and Open route enables", async () => {
    const fresh = await newPage(theme);
    const p = fresh.page;
    try {
      await p.keyboard.press("n");
      await p.getByRole("combobox", { name: "From" }).waitFor({ timeout: 5000 });
      await p.getByRole("combobox", { name: "From" }).fill("las");
      await p.keyboard.press("Enter");
      await p.getByRole("combobox", { name: "To" }).fill("phx");
      await p.keyboard.press("Enter");
      await p.waitForTimeout(600);
      // Not yet a hub: the callout says so and offers the unlock with its cost.
      const unlockBox = p.getByRole("group", { name: "LAS is not a hub" });
      await unlockBox.waitFor({ timeout: 5000 });
      assert(await p.getByRole("button", { name: "Open route" }).isDisabled(), "Open route should be disabled before LAS has aircraft");
      // Cash in the top bar ("$152.55M"; the hall look draws it with flaps, so wait for them to settle).
      const cashM = async () => { await p.waitForTimeout(1500); const t = (await p.locator(".stat").filter({ has: p.locator(".k", { hasText: /^Cash$/ }) }).locator(".v").textContent()).replace(/\s/g, ""); return parseFloat(t.replace(/[^0-9.]/g, "")) * (t.includes("B") ? 1000 : t.includes("M") ? 1 : 1e-6); };
      const unlockBtn = unlockBox.getByRole("button", { name: /Unlock hub \$/ });
      const costM = parseFloat((await unlockBtn.innerText()).replace(/[^0-9.]/g, "")) * ((await unlockBtn.innerText()).includes("M") ? 1 : 1e-3);
      const cash0 = await cashM();
      await unlockBtn.click();
      // The base is paid for at once, so the sandbox asks first and says it outlives Cancel.
      const confirmBox = p.getByRole("alertdialog", { name: "Confirm hub at LAS" });
      await confirmBox.waitFor({ timeout: 3000 });
      assert(/stays if you cancel/.test(await confirmBox.innerText()) && /Separate purchase/.test(await confirmBox.innerText()), "the confirm step should say the hub is a separate purchase that stays after Cancel");
      // Backing out costs nothing.
      await confirmBox.getByRole("button", { name: "Back" }).click();
      assert(Math.abs((await cashM()) - cash0) < 0.006, "backing out of the hub purchase changed cash");
      await unlockBtn.click();
      await confirmBox.getByRole("button", { name: /^Pay \$/ }).click();
      // Paying charges the disclosed price once.
      const paid = cash0 - (await cashM());
      assert(Math.abs(paid - costM) < 0.011, `hub purchase charged ${paid.toFixed(2)}M, disclosed ${costM}M`);
      // Now a hub with nothing based there: the move control lists idle aircraft.
      const moveBox = p.getByRole("group", { name: "Move aircraft to LAS" });
      await moveBox.waitFor({ timeout: 5000 });
      assert(await moveBox.getByRole("button", { name: /^Move aircraft to LAS/ }).isDisabled(), "move button should be disabled until an aircraft is ticked");
      await shot(p, theme, "route-hub-callout");
      await moveBox.locator('input[type=checkbox]:not([disabled])').first().check();
      await moveBox.getByRole("button", { name: /^Move 1 aircraft to LAS/ }).click();
      await p.waitForTimeout(500);
      // Validation updates at once: callout gone, block hours free, Open route enabled.
      assert(await moveBox.count() === 0, "callout should disappear once the origin can fly the draft");
      assert(await p.getByRole("button", { name: "Open route" }).isEnabled(), `Open route still disabled: ${await p.locator(".rc-msgs, .rc-hours").allInnerTexts()}`);
    } finally { await p.close(); }
  });

  await check(theme, "order an aircraft and see a pending order", async () => {
    await page.reload();
    await page.waitForFunction(() => window.__argMap && window.__argMap.loaded(), null, { timeout: 30000 });
    await nav(page, "Orders / Offers");
    await page.locator(".order-form .ap-toggle").waitFor();
    await page.locator("#ord-qty").fill("2");
    // Every order goes into a category: there is no "None", and the default is an existing category or a named new one.
    const catOpts = await page.locator("#ord-cat option").allInnerTexts();
    assert(!catOpts.some((o) => /^none$/i.test(o)) && catOpts.length > 0, `order category options: ${catOpts.join(", ")}`);
    await page.getByRole("button", { name: "Place order" }).click();
    // A purchase (or any deposit over $10M) now asks for confirmation before it is placed; nothing may be ordered until Confirm.
    const confirmGroup = page.getByRole("group", { name: "Confirm order" });
    await confirmGroup.waitFor({ timeout: 5000 });
    assert(/not refundable/i.test(await confirmGroup.innerText()), "confirm step does not say the deposit is not refundable");
    assert(!/0 of 2/.test(await page.locator("#panel-orders").innerText()), "order was placed before Confirm");
    await confirmGroup.getByRole("button", { name: "Confirm" }).click();
    await page.waitForTimeout(600);
    const txt = await page.locator("#panel-orders").innerText();
    assert(/0 of 2/.test(txt), `pending order row not shown: ${txt.slice(txt.indexOf("Pending orders"), txt.indexOf("Pending orders") + 200)}`);
    await shot(page, theme, "order-pending");
    await nav(page, "Fleet");
    await heading(page, "Fleet");
    await page.waitForTimeout(400);
    assert(/on order/i.test(await page.locator("main.view").innerText()), "Fleet does not show aircraft on order");
  });

  await check(theme, "aircraft picker: manufacturer column, family tabs, variant tiles with side view, keyboard, no page scroll", async () => {
    await nav(page, "Orders / Offers");
    const ap = page.locator(".order-form .ap");
    await ap.locator(".ap-toggle").waitFor();
    if ((await ap.locator(".ap-toggle").getAttribute("aria-expanded")) !== "true") await ap.locator(".ap-toggle").click();
    const mans = ap.locator(".ap-mans [role=tab]");
    assert((await mans.count()) >= 2, "expected manufacturer tabs");
    assert((await ap.locator(".ap-mans [role=tab][tabindex='0']").count()) === 1, "manufacturer list must have exactly one tab stop");
    await ap.locator(".ap-man", { hasText: "Boeing" }).click();
    assert((await ap.locator(".ap-man[aria-selected=true]").innerText()).includes("Boeing"), "Boeing not highlighted");
    await ap.locator(".ap-fam").first().click();
    assert((await ap.locator(".ap-var").count()) >= 1, "no variant tiles after choosing a family");
    // A tile shows either the type's drawing (img.ap-drawing) or, when it has none, the drawn side view (svg).
    assert((await ap.locator(".ap-var svg[role=img], .ap-var img.ap-drawing").count()) === (await ap.locator(".ap-var").count()), "every variant tile needs a drawing or a side view");
    const pic = ap.locator(".ap-var svg[role=img], .ap-var img.ap-drawing").first();
    const label = (await pic.getAttribute("aria-label")) ?? (await pic.getAttribute("alt"));
    assert(label && label.length < 80, `tile picture label: ${label}`);
    // Arrow keys move focus along the family tabs; roving tabindex follows.
    await ap.locator(".ap-fam").first().focus();
    if ((await ap.locator(".ap-fam").count()) > 1) {
      await page.keyboard.press("ArrowRight");
      assert(await page.evaluate(() => document.activeElement?.matches(".ap-fam") && document.activeElement === document.querySelectorAll(".order-form .ap-fam")[1]), "ArrowRight did not move to the next family");
      assert((await ap.locator(".ap-fam[tabindex='0']").count()) === 1, "family list must keep one tab stop");
    }
    await ap.locator(".ap-man").first().focus();
    await page.keyboard.press("ArrowDown");
    assert(await page.evaluate(() => document.activeElement === document.querySelectorAll(".order-form .ap-man")[1]), "ArrowDown did not move to the next manufacturer");
    await shot(page, theme, "picker-open");
    // Narrow width: manufacturers collapse to a row, page does not scroll sideways.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => { const t = [...document.querySelectorAll(".order-form .ap-man")].map((e) => e.getBoundingClientRect().top); return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bodySw: document.body.scrollWidth, tops: t, panel: (document.querySelector(".order-form .ap-body")).scrollWidth - (document.querySelector(".order-form .ap-body")).clientWidth }; });
    assert(m.sw <= m.cw + 1 && m.bodySw <= m.cw + 1, `page scrolls horizontally at 390px: ${JSON.stringify(m)}`);
    assert(m.panel <= 1, `picker overflows horizontally at 390px: ${JSON.stringify(m)}`);
    await shot(page, theme, "picker-narrow");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press("Escape");
  });

  await check(theme, "cabin designer is interactive", async () => {
    await nav(page, "Cabin designer");
    await pickType(page.locator(".cabin-picker"), "Airbus", "A350", "A350-900");
    await page.waitForTimeout(300);
    await shot(page, theme, "cabin");
  });

  await check(theme, "service and loyalty: tier comparison, hub lounge, card review", async () => {
    await nav(page, "Service & loyalty");
    await heading(page, "Service & loyalty");
    const tiers = page.locator("#svc-loyalty .svc-compare tbody tr:last-child button"); // None, Miles, Miles + elite tiers
    assert((await tiers.count()) === 3, "loyalty comparison should have three tier columns");
    const cmp = await page.locator("#svc-loyalty .svc-compare").innerText();
    assert(/Cost, 30 days/.test(cmp) && /Profit, next 30 days/.test(cmp) && /On switching/.test(cmp), `comparison rows missing: ${cmp.slice(0, 160)}`);
    await tiers.nth(1).click();
    assert((await tiers.nth(1).getAttribute("aria-pressed")) === "true", "loyalty choice did not stick");
    const lax = page.locator("#svc-lounges button", { hasText: "LAX" });
    await lax.click();
    assert((await lax.getAttribute("aria-pressed")) === "true", "LAX lounge did not open");
    const review = page.locator("#svc-cards").getByRole("button", { name: "Review" });
    if (await review.count()) {
      await review.first().click();
      const box = await page.locator("#svc-cards .svc-review").innerText();
      assert(/ends/.test(box) && /repays/.test(box), `card review lacks the term or the early-exit rule: ${box.slice(0, 160)}`);
      await page.locator("#svc-cards .svc-review").getByRole("button", { name: "Back" }).click();
    } else {
      const cards = await page.locator("#svc-cards").innerText();
      assert(/Banks bid/.test(cards), `card tile shows neither offers nor the wait reason: ${cards.slice(0, 120)}`);
    }
    await page.locator(".toast-x").evaluateAll((els) => els.forEach((e) => e.click()));
    await shot(page, theme, "service");
    // Undo, so later checks see the starting airline.
    await lax.click();
    await tiers.nth(0).click();
    assert((await tiers.nth(0).getAttribute("aria-pressed")) === "true", "could not close the programme again");
    await nav(page, "Map");
  });

  // Modals (B09): Tab and Shift+Tab stay inside, the page behind is inert, focus returns to the opener.
  const trapCheck = async (name, openFn, openerSel, dialogName) => {
    await check(theme, `${name}: traps focus, inerts the background, returns focus to the opener`, async () => {
      await openFn();
      const dlg = page.getByRole("dialog", { name: dialogName });
      await dlg.waitFor({ timeout: 4000 });
      const inside = () => page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"));
      for (let i = 0; i < 14; i++) { await page.keyboard.press("Tab"); assert(await inside(), `Tab ${i + 1} left the dialog`); }
      for (let i = 0; i < 14; i++) { await page.keyboard.press("Shift+Tab"); assert(await inside(), `Shift+Tab ${i + 1} left the dialog`); }
      assert(await page.evaluate(() => document.getElementById("root")?.hasAttribute("inert")), "page behind the dialog is not inert");
      await page.keyboard.press("Escape");
      await dlg.waitFor({ state: "detached", timeout: 3000 });
      assert(!(await page.evaluate(() => document.getElementById("root")?.hasAttribute("inert"))), "inert left behind after close");
      if (openerSel) assert(await page.evaluate((sel) => document.activeElement === document.querySelector(sel) || !!document.activeElement?.matches(sel), openerSel), "focus did not return to the opener");
    });
  };
  await trapCheck("Save dialog", async () => { await nav(page, "Settings"); await page.getByRole("button", { name: "Save…" }).click(); }, ".view .setting button", "Save and load");
  await trapCheck("Command palette", async () => { await nav(page, "Map"); await page.keyboard.press("Control+k"); }, null, "Command palette");
  await trapCheck("Shortcuts overlay", async () => { await nav(page, "Map"); await page.keyboard.press("?"); }, null, "Keyboard shortcuts");
  await trapCheck("Cabin dialog", async () => { await nav(page, "Orders / Offers"); await page.getByRole("button", { name: /design cabin/i }).first().click(); }, ".order-form button", /cabin/i);

  // Narrow layouts (B07) and the time pill (B08).
  await check(theme, "narrow widths (633, 390, 360): no horizontal scroll, top bar items do not overlap", async () => {
    for (const [w, h] of [[633, 615], [390, 844], [360, 740]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const v of ["Map", "Routes", "Fleet", "Orders / Offers", "Finance", "Competitors", "Settings", "Cabin designer"]) {
        await nav(page, v);
        await page.waitForTimeout(150);
        const m = await page.evaluate(() => {
          const de = document.documentElement, view = document.querySelector("main.view");
          const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
          const overlap = (a, b) => !!a && !!b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
          const bar = [".brand", ".topbar-right"].map(r);
          const stats = [...document.querySelectorAll(".stats .stat")].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
          const items = [...bar, ...stats];
          let clash = false; for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (overlap(items[i], items[j])) clash = true;
          const tb = document.querySelector(".topbar");
          return { doc: de.scrollWidth - de.clientWidth, view: view ? view.scrollWidth - view.clientWidth : 0, clash, topbar: tb.scrollWidth - tb.clientWidth, rects: items.map((i) => i && [Math.round(i.left), Math.round(i.right), Math.round(i.top)]).join(" "), tbw: tb.clientWidth };
        });
        assert(m.doc <= 0 && m.view <= 1, `${w}px ${v}: horizontal scroll (doc ${m.doc}, view ${m.view})`);
        assert(!m.clash && m.topbar <= 1, `${w}px ${v}: top bar items overlap or overflow (${m.rects}; topbar ${m.tbw}, overflow ${m.topbar})`);
      }
      await shot(page, theme, `narrow-${w}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await check(theme, "time pill and notification pill never cover content at 1280x720 and 125% scale", async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
    for (const v of ["Routes", "Fleet", "Orders / Offers", "Finance", "Competitors", "Settings", "Cabin designer"]) {
      await nav(page, v);
      await page.waitForTimeout(250);
      const hits = await page.evaluate(() => {
        document.querySelectorAll("main.view, main.view *").forEach((e) => { if (e.scrollHeight > e.clientHeight + 4) e.scrollTop = e.scrollHeight; });
        const pills = [".time-pill", ".dock-min"].map((x) => document.querySelector(x)).filter(Boolean).map((x) => x.getBoundingClientRect());
        const vb = document.querySelector("main.view").getBoundingClientRect();
        const out = [];
        for (const el of document.querySelectorAll("main.view button, main.view input, main.view select, main.view a, main.view [role=tab], main.view h2, main.view p, main.view td, main.view li")) {
          const b = el.getBoundingClientRect();
          if (!b.width || !b.height || b.bottom < vb.top || b.top > vb.bottom) continue;
          if (pills.some((q) => b.left < q.right && b.right > q.left && b.top < q.bottom && b.bottom > q.top)) out.push(`${el.tagName} "${(el.textContent || "").trim().slice(0, 24)}"`);
        }
        return out;
      });
      assert(hits.length === 0, `${v}: ${hits[0]} sits under a floating pill`);
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.setViewportSize({ width: 1440, height: 900 });
    await nav(page, "Map");
  });

  await check(theme, "plays 90 simulated days at speed 5 without errors", async () => {
    await nav(page, "Map");
    const d0 = await simDay(page);
    await page.keyboard.press("5");
    await page.waitForFunction(() => /Speed 5/.test(document.querySelector(".speed-btn[aria-pressed=true]")?.getAttribute("aria-label") ?? "") || true);
    const t0 = Date.now();
    let d = d0;
    while (Date.now() - t0 < 60000 && d - d0 < 90) {
      await page.waitForTimeout(500);
      d = await simDay(page);
      // Auto-slow/pause on decisions or deliveries: keep it going.
      if ((await page.getByRole("button", { name: "Resume" }).count()) === 1) await page.keyboard.press("5");
      for (const b of await page.getByRole("button", { name: /^(Dismiss|Later|Snooze)/ }).all()) await b.click().catch(() => {});
    }
    assert(d - d0 >= 90, `only ${d - d0} days in 60s`);
    await shot(page, theme, "after-90-days");
    await page.keyboard.press("Space");
  });

  // The rate checks measure the clock; if a card or the game pauses mid-check, the failure message says so.
  for (const sp of [1, 2, 3, 4]) {
    await check(theme, `speed ${sp}: date advances at roughly the expected rate`, async () => {
      await nav(page, "Map");
      for (const b of await page.getByRole("button", { name: /^(Dismiss|Later|Snooze)/ }).all()) await b.click().catch(() => {});
      await page.keyboard.press(String(sp));
      const rate = { 1: 0.25, 2: 0.5, 3: 1.5, 4: 3.5 }[sp];
      const d0 = await simDay(page);
      const t0 = Date.now();
      await page.waitForTimeout(sp <= 2 ? 8000 : 3500);
      const secs = (Date.now() - t0) / 1000;
      const d1 = await simDay(page);
      const state = (await page.getByRole("button", { name: "Resume" }).count()) === 1 ? "game was paused (decision or alert)" : `speed ${await speedPressed(page)}`;
      await page.keyboard.press("Space");
      const exp = rate * secs;
      assert(d1 > d0, `date did not advance at speed ${sp}`);
      assert(d1 - d0 <= exp * 1.6 + 2, `advanced too fast at speed ${sp}: ${d1 - d0} days in ${secs.toFixed(1)}s (expected about ${exp.toFixed(1)})`);
      assert(d1 - d0 >= exp * 0.25 - 1, `advanced too slowly at speed ${sp}: ${d1 - d0} days in ${secs.toFixed(1)}s (expected about ${exp.toFixed(1)}; ${state})`);
    });
  }


  await check(theme, "start screen: choose a home airport and airline name, game starts there with derived routes", async () => {
    const p2 = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = [];
    p2.on("pageerror", (e) => errs.push(e.message));
    await p2.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p2.goto(`${base}?skin=${SKIN}`);
    // The title menu comes first; New game opens the setup screen.
    await p2.getByRole("navigation", { name: "Title menu" }).getByRole("button", { name: "New game" }).click({ timeout: 30000 });
    await p2.locator("#start-hub").waitFor({ timeout: 30000 });
    assert((await p2.locator("#start-hub option").count()) >= 55, "hub list should offer about 60 airports");
    await p2.locator("#start-airline").fill("Thames Air");
    // The home airport is picked on the map: zoom to Europe and click London Heathrow; the list follows.
    // Zooming to Europe moves the home airport there (its largest hub), so the list never names a city off the map.
    await p2.locator(".start-map").getByRole("button", { name: "Europe" }).click();
    assert((await p2.locator("#start-hub").inputValue()) === "LHR", "zooming to Europe should pick its largest hub");
    await p2.locator('.start-map .hub[data-id="CDG"]').click();
    assert((await p2.locator("#start-hub").inputValue()) === "CDG", "clicking CDG on the map should choose it");
    await p2.locator('.start-map .hub[data-id="LHR"]').click();
    assert((await p2.locator("#start-hub").inputValue()) === "LHR", "clicking LHR on the map should choose it");
    await p2.getByRole("button", { name: "Start game" }).click();
    await p2.locator(".topbar .brand strong", { hasText: "Thames Air" }).waitFor({ timeout: 15000 });
    assert(/LHR/.test(await p2.locator(".brand").innerText()), "hub chip should say LHR");
    await p2.getByRole("button", { name: "Routes", exact: true }).click();
    await p2.getByRole("heading", { level: 1, name: "Routes" }).waitFor();
    const txt = await p2.locator("main.view").innerText();
    assert(/LHR.{1,3}[A-Z]{3}/.test(txt) && !/LAX/.test(txt), `routes should start at LHR: ${txt.slice(0, 200)}`);
    assert(errs.length === 0, `page errors: ${errs[0]}`);
    await p2.close();
  });

  await check(theme, "scenarios page: pick a scenario, start it at its hub and year", async () => {
    const p2 = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = [];
    p2.on("pageerror", (e) => errs.push(e.message));
    await p2.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p2.goto(`${base}?skin=${SKIN}`);
    await p2.getByTestId("open-scenarios").click();
    await p2.getByRole("heading", { level: 1, name: "Scenarios" }).waitFor({ timeout: 15000 });
    assert((await p2.locator(".scn-card").count()) >= 6, "scenario cards missing");
    await p2.getByTestId("scenario-crossroads").click();
    assert(/Dubai, 2005/.test(await p2.locator(".scn-detail").innerText()), "the chosen scenario's brief should show");
    await shot(p2, theme, "scenarios");
    await p2.locator(".scn-start").click();
    await p2.locator(".topbar .brand").waitFor({ timeout: 15000 });
    assert(/DXB/.test(await p2.locator(".brand").innerText()), "hub chip should say DXB");
    assert(/Dunes Air International/.test(await p2.locator(".brand").innerText()), "the scenario airline name should show in the top bar");
    assert(/2005/.test(await p2.locator(".stat", { hasText: "Date" }).locator(".v").textContent()), "the game should start in 2005");
    assert(errs.length === 0, `page errors: ${errs[0]}`);
    await p2.close();
  });

  // Deep dive #33 and #37: a short scenario with a sustained-routes goal; the goal panel reads the weekly streaks.
  await check(theme, "short scenario: Island network runs 2 years and its goal panel counts 12-week profit streaks", async () => {
    const p3 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p3.on("pageerror", (e) => errs.push(e.message));
    await p3.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p3.goto(base + "?skin=" + SKIN);
    await p3.getByTestId("open-scenarios").click();
    const card = p3.getByTestId("scenario-island-network");
    assert(/2 years/.test(await card.innerText()), "the card should show the campaign length");
    await card.click();
    assert(await p3.locator(".scn-start").isVisible(), "Start should be on screen without scrolling");
    await p3.locator(".scn-start").click();
    await p3.locator(".topbar .brand").waitFor({ timeout: 15000 });
    await p3.waitForFunction(() => window.__argTest, null, { timeout: 15000 });
    await p3.evaluate(() => window.__argTest.stepDays(14));
    await p3.getByRole("button", { name: "Game", exact: true }).click();
    await p3.getByTestId("menu-goal").click();
    assert(/8 routes that have each made money 12 weeks running/.test(await p3.getByTestId("goal-target").innerText()), "goal text");
    const st = await p3.getByTestId("goal-status").innerText();
    assert(/made money 12 weeks running; you need 8/.test(st) && /building (a streak|streaks)/.test(st), "standing: " + st);
    await shot(p3, theme, "goal-sustained");
    assert(errs.length === 0, "page errors: " + errs[0]);
    await p3.close();
  });

  // Deep dive on 8d01b88: in Open skies, ORD-BOS at 12/wk in the Narrowbody pool silently cut ATL, DTW and PHL. The creator must
  // name the cuts and "Protect them" must pick a frequency that cuts nothing.
  await check(theme, "route creator names the flights a new route would cut, and Protect them clears it", async () => {
    const p4 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p4.on("pageerror", (e) => errs.push(e.message));
    await p4.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p4.goto(base + "?skin=" + SKIN);
    await p4.getByTestId("open-scenarios").click();
    await p4.getByTestId("scenario-deregulation").click();
    await p4.locator(".scn-start").click();
    await p4.locator(".topbar .brand").waitFor({ timeout: 15000 });
    await p4.keyboard.press("n");
    await p4.getByRole("combobox", { name: "From" }).fill("ord");
    await p4.keyboard.press("Enter");
    await p4.getByRole("combobox", { name: "To" }).fill("bos");
    await p4.keyboard.press("Enter");
    const freqIn = p4.locator(".rc-freqrow input[type=number]");
    await freqIn.fill("12");
    await freqIn.press("Tab");
    const block = p4.locator(".rc-displace");
    await block.waitFor({ timeout: 8000 });
    const txt = await block.innerText();
    assert(/ATL/.test(txt) && /DTW/.test(txt) && /PHL/.test(txt), "the cuts should name ATL, DTW and PHL: " + txt);
    await shot(p4, theme, "route-displaced");
    await block.getByRole("button", { name: "Keep them" }).click();
    await p4.waitForTimeout(600);
    assert((await p4.locator(".rc-displace").count()) === 0, "Protect them should leave no cuts");
    const f = Number(await freqIn.inputValue());
    assert(f > 0 && f < 12, "protected frequency should be below 12, got " + f);
    assert(errs.length === 0, "page errors: " + errs[0]);
    await p4.close();
  });

  // Markets slice: the route creator prices fuel at today's quote with a +20% case, and Finance shows the fuel card.
  await check(theme, "fuel: route creator shows the +20% fuel case, Finance shows the fuel card", async () => {
    const p5 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p5.on("pageerror", (e) => errs.push(e.message));
    await p5.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p5.goto(`${base}?${QUERY}&paused=1`);
    await p5.waitForFunction(() => window.__argMap && window.__argMap.loaded(), null, { timeout: 30000 });
    await p5.keyboard.press("n");
    await p5.getByRole("combobox", { name: "From" }).fill("lax");
    await p5.keyboard.press("Enter");
    await p5.getByRole("combobox", { name: "To" }).fill("sjc");
    await p5.keyboard.press("Enter");
    const line = p5.locator(".rc-fuel");
    await line.waitFor({ timeout: 8000 });
    const lt = await line.innerText();
    // The creator's line is compact (cost and the +20% case); the price per gallon is in its tooltip.
    assert(/fuel/i.test(lt) && /\+20%/.test(lt) && /\$\d+\.\d\d a gallon/.test((await line.getAttribute("title")) ?? ""), "creator fuel line: " + lt);
    await shot(p5, theme, "fuel-creator");
    await p5.keyboard.press("Escape");
    await p5.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => {});
    await p5.keyboard.press("5");
    await p5.waitForTimeout(2500);
    await p5.keyboard.press("Space");
    // The inspector's $/gal link opens Finance scrolled to the fuel card (in dev too, where StrictMode renders twice).
    await p5.evaluate(async () => {
      const { bridge } = await import("/src/sim/useSim.ts");
      const { useUi } = await import("/src/store.ts");
      useUi.getState().select({ kind: "route", id: bridge.getState().routes[0].id });
    });
    await p5.locator("[data-testid=fuel-link]").first().click({ timeout: 8000 });
    const card = p5.locator("section[aria-label=Fuel]");
    await card.waitFor({ timeout: 8000 });
    await p5.waitForTimeout(800);
    const top = await card.evaluate((el) => el.getBoundingClientRect().top);
    assert(top >= 0 && top < 360, `fuel link should scroll the fuel card into view, top ${Math.round(top)}`);
    // Followed again while Finance is already open (inspector from the palette), it still scrolls, and leaves nothing pending.
    await p5.evaluate(() => { document.querySelector("main")?.scrollTo?.(0, 0); document.getElementById("fin-fuel")?.closest("[class*=view], main")?.scrollTo?.(0, 0); window.scrollTo(0, 0); });
    await p5.waitForTimeout(300);
    const before = await card.evaluate((el) => el.getBoundingClientRect().top);
    await p5.evaluate(async () => {
      const { bridge } = await import("/src/sim/useSim.ts");
      const { useUi } = await import("/src/store.ts");
      useUi.getState().select({ kind: "route", id: bridge.getState().routes[0].id });
    });
    await p5.locator("[data-testid=fuel-link]").first().click({ timeout: 8000 });
    await p5.waitForTimeout(800);
    const again = await card.evaluate((el) => el.getBoundingClientRect().top);
    assert(before > 360 && again >= 0 && again < 360, `second fuel link should scroll too: ${Math.round(before)} -> ${Math.round(again)}`);
    await nav(p5, "Finance");
    const ct = await card.innerText();
    assert(/\/gal today/.test(ct) && /fuel \+20%/.test(ct), "fuel card text: " + ct.slice(0, 200));
    assert((await card.locator(".fuel-bars li").count()) > 0, "fuel card should list routes by fuel bill");
    await card.scrollIntoViewIfNeeded();
    await shot(p5, theme, "fuel-finance");
    assert(errs.length === 0, "page errors: " + errs[0]);
    await p5.close();
  });

  await check(theme, "takeover: bid in the dock, review, counter risk, accept, closing opens the checklist, Make an offer", async () => {
    const p7 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p7.on("pageerror", (e) => errs.push(e.message));
    p7.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await p7.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p7.goto(`${base}?${QUERY}&paused=1`);
    await p7.waitForFunction(() => window.__argMap && window.__argMap.loaded(), null, { timeout: 30000 });
    let ok = false;
    for (let i = 0; i < 12 && !ok; i++) { await p7.evaluate(() => window.__argTest.stepDays(30)); ok = await p7.evaluate(() => window.__argTest.forceTakeoverBid()); }
    assert(ok, "no rival could bid within a year");
    assert((await p7.locator("button[aria-label=Resume]").count()) > 0, "a bid should pause the clock");
    await p7.locator("[data-testid=dock-deal]").click();
    const review = p7.locator(".deal-review");
    await review.waitFor();
    assert(/offers \$\d/i.test(await review.locator("h1").innerText()), "review title");
    await shot(p7, theme, "deal-review");
    await review.locator(".deal-counter summary").click();
    // A commitment shows what it costs the buyer before it is sent, from the route's weekly profit today.
    const commitSel = review.locator(".deal-form select").first();
    const firstRoute = await commitSel.locator("option").nth(1).getAttribute("value");
    await commitSel.selectOption(firstRoute);
    assert(/a week/.test(await p7.locator("[data-testid=deal-commit-cost]").innerText()), "commitment cost line");
    await commitSel.selectOption("");
    const price = Number(await p7.inputValue("[data-testid=deal-price]"));
    await p7.fill("[data-testid=deal-price]", String(Math.round(price * 1.3)));
    assert(/Risky/.test(await p7.locator("[data-testid=deal-risk]").innerText()), "a 30% higher ask should be flagged risky");
    await p7.fill("[data-testid=deal-price]", String(price));
    assert(/Safe/.test(await p7.locator("[data-testid=deal-risk]").innerText()), "the same price should be safe");
    await p7.click("[data-testid=deal-counter-send]");
    assert((await review.locator(".deal-counter").count()) === 0, "only one counter");
    const brand = (await p7.locator("[data-testid=deal-accept-rival]").isEnabled()) ? "rival" : "player";
    await p7.click(`[data-testid=deal-accept-${brand}]`);
    assert(/closes/i.test(await review.locator(".deal-kicker").innerText()), "accepted deal shows its closing date");
    await p7.keyboard.press("Escape");
    await p7.evaluate(() => window.__argTest.stepDays(31));
    const integ = p7.locator(".deal-review.integ");
    await integ.waitFor({ timeout: 5000 });
    assert(/integrating/i.test(await integ.locator("h1").innerText()), "checklist title");
    await shot(p7, theme, "deal-integration");
    // A cut on a shared route is stored and confirmed in its row (it once failed silently behind the modal).
    const dupRow = integ.locator(".integ-table").first().locator("tbody tr").first();
    if (await dupRow.locator("input").count()) {
      const was = Number(await dupRow.locator("input").inputValue());
      const to = Math.max(1, was - 3);
      await dupRow.locator("input").fill(String(to));
      await dupRow.getByRole("button", { name: "Apply" }).click();
      const msg = integ.locator("[data-testid^=integ-msg-]").first();
      assert(new RegExp(`Scheduled ${to}/wk`).test(await msg.innerText()), "Apply confirms the stored schedule in the row: " + (await msg.innerText()));
      assert(Number(await dupRow.locator("input").inputValue()) === to, "the box shows the stored schedule");
    }
    // Planning (#47-#50): the 30-day cash line from a forward run, payments due, the hours gauge and the 13-week reserve chart.
    await p7.locator("[data-testid=integ-reserve]").waitFor({ timeout: 15000 });
    assert(/^\$/.test(await p7.locator("[data-testid=integ-cash30]").innerText()), "cash in 30 days");
    assert(/Due in the next 30 days/.test(await p7.locator("[data-testid=integ-outlook]").innerText()), "payments line");
    assert((await p7.locator("[data-testid=integ-hours-table] tbody tr").count()) > 0, "hours gauge rows");
    await shot(p7, theme, "deal-integration-plan");
    await p7.locator("[data-testid=integ-hours-table]").scrollIntoViewIfNeeded();
    await shot(p7, theme, "deal-integration-hours");
    // The Cash section names which reserve each figure uses: today's, and the combined airline's on the chart.
    await p7.locator("[data-testid=integ-reserve]").scrollIntoViewIfNeeded();
    const cashText = await p7.locator("[data-testid=integ-reserve]").locator("xpath=..").innerText();
    assert(/today's reserve/.test(cashText), "cash section names today's reserve: " + cashText.slice(0, 200));
    await shot(p7, theme, "deal-integration-cash");
    for (const item of ["duplicates", "commitments", "leases", "cash"]) await p7.click(`[data-testid=integ-done-${item}]`);
    await p7.click("[data-testid=integ-resume]");
    assert((await p7.locator("[data-testid=dock-integration]").count()) === 0, "finished checklist leaves the dock");
    // The 30-day review (#51) arrives in the dock and leaves it once read.
    await p7.evaluate(() => window.__argTest.stepDays(30));
    await p7.locator("[data-testid=dock-integ-review]").click();
    assert(/planned round trips/.test(await p7.locator("[data-testid=integ-review]").innerText()), "review text");
    await shot(p7, theme, "deal-integration-review");
    await p7.click("[data-testid=integ-done-review]");
    await p7.keyboard.press("Escape");
    assert((await p7.locator("[data-testid=dock-integ-review]").count()) === 0, "a read review leaves the dock");
    await p7.keyboard.press("Space");
    await nav(p7, "Competitors");
    await p7.getByRole("tab", { name: "Airlines" }).click();
    await p7.locator("table.data tbody th .row-link").first().click();
    await p7.click("[data-testid=make-offer]");
    const offer = p7.locator(".deal-offer");
    await offer.waitFor();
    assert(/can pay up to/i.test(await offer.innerText()), "offer dialog text");
    await shot(p7, theme, "deal-offer");
    await p7.keyboard.press("Escape");
    assert(errs.length === 0, "page errors: " + errs[0]);
    await p7.close();
  });

  await check(theme, "company value: Finance shows the estimate and its bridge, Competitors shows value bands", async () => {
    const p6 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p6.on("pageerror", (e) => errs.push(e.message));
    await p6.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p6.goto(`${base}?${QUERY}&paused=1`);
    await p6.waitForFunction(() => window.__argMap && window.__argMap.loaded(), null, { timeout: 30000 });
    await p6.keyboard.press("5");
    await nav(p6, "Finance");
    const card = p6.locator("section[aria-label='Company value']");
    await card.waitFor({ timeout: 8000 });
    // Two month ends are needed for a bridge (1 Feb and 1 Mar): up to 15 days a second at top speed.
    await card.locator(".value-bridge li").first().waitFor({ timeout: 20000 });
    await p6.keyboard.press("Space");
    const ct = await card.innerText();
    assert(/Estimated value/i.test(ct) && /on last month/.test(ct) && /A year.s earnings/i.test(ct), "value card text: " + ct.slice(0, 300).replace(/\n/g, " | "));
    // The formula tiles add up to the headline: operations + aircraft + cash (or less the overdraft) = value.
    const money = (t) => { const m = t.match(/(-|−)?\$([\d.]+)([KMB])?/); if (!m) return NaN; const k = { K: 1e3, M: 1e6, B: 1e9 }[m[3]] ?? 1; return (m[1] ? -1 : 1) * Number(m[2]) * k; };
    const tiles = await card.locator(".value-formula li").allInnerTexts();
    assert(tiles.length === 5, "five formula tiles, got " + tiles.length);
    const tv = tiles.map((t) => money(t.split("\n").find((l) => /\$/.test(l)) ?? ""));
    const cashSign = /Overdraft/.test(tiles[3]) ? -1 : 1;
    assert(Math.abs(tv[1] + tv[2] + cashSign * tv[3] - tv[4]) <= 0.02e6 + Math.abs(tv[4]) * 1e-3, "formula tiles should add up: " + tiles.join(" | ").replace(/\n/g, " "));
    const rows = await card.locator(".value-bridge li").count();
    assert(rows >= 4, "bridge should show last month, earnings, cash and now; got " + rows);
    await card.scrollIntoViewIfNeeded();
    await shot(p6, theme, "value-finance");
    await nav(p6, "Competitors");
    await p6.getByRole("tab", { name: "Airlines" }).click();
    const head = await p6.locator("table.data thead").first().innerText();
    assert(/Value \(est\.\)/i.test(head) && /Margin/i.test(head) && /Cash/i.test(head), "airlines table headers: " + head);
    assert(/You, exact figures/i.test(await p6.locator("[data-testid=rivals-you]").innerText()), "your own row in the airlines table");
    await shot(p6, theme, "value-airlines");
    assert(errs.length === 0, "page errors: " + errs[0]);
    await p6.close();
  });

  // Playtest brief: at step 9 one click on Finance switches screens, clears the route drawer and advances the tutorial.
  // One run clicks Finance with the drawer open, the other closes the drawer by hand first.
  for (const drawerPath of [true, false]) await check(theme, `tutorial step 9: one Finance click advances ${drawerPath ? "with the route drawer open" : "after closing the drawer"}`, async () => {
    const p3 = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = [];
    p3.on("pageerror", (e) => errs.push(e.message));
    await p3.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await p3.goto(base + "?skin=" + SKIN);
    const stepNo = async () => Number((/step (\d+) of/.exec((await p3.locator(".tut-step").textContent()) ?? "") ?? [])[1]);
    const toolbar = (label) => p3.locator('.toolbar button[aria-label="' + label + '"]');
    await p3.locator(".start-tutorial").click();
    await p3.locator(".tut-card button.primary", { hasText: "Start" }).click();
    await toolbar("Fleet").click();
    await p3.locator(".tut-card button.primary", { hasText: "Accept" }).click();
    await p3.keyboard.press("5");
    await p3.waitForFunction(() => /step 5 of/.test(document.querySelector(".tut-step")?.textContent ?? ""), null, { timeout: 60000 });
    await toolbar("Routes").click();
    await p3.locator("button.row-link").first().click();
    await p3.locator('.route-panel button[aria-label="One more flight per week"]').click();
    await p3.locator(".route-panel button", { hasText: "Apply changes" }).click();
    await p3.locator(".tut-card button.primary", { hasText: "Accept" }).click();
    await p3.waitForFunction(() => /step 9 of/.test(document.querySelector(".tut-step")?.textContent ?? ""), null, { timeout: 5000 });
    assert((await p3.locator(".route-panel").count()) === 1, "the route drawer should be open at step 9");
    if (!drawerPath) {
      await p3.locator('.route-panel button[aria-label^="Close"]').first().click();
      assert((await p3.locator(".route-panel").count()) === 0, "the drawer did not close");
      assert((await stepNo()) === 9, "closing the drawer should not move the tutorial");
    }
    await toolbar("Finance").click();
    await p3.waitForFunction(() => /step 10 of/.test(document.querySelector(".tut-step")?.textContent ?? ""), null, { timeout: 3000 }).catch(() => {});
    assert((await p3.evaluate(() => document.documentElement.dataset.view)) === "finance", "one click should open Finance");
    assert((await p3.locator(".route-panel").count()) === 0, "the route drawer should close");
    assert((await stepNo()) === 10, "the tutorial should be on step 10, got " + (await stepNo()));
    assert(errs.length === 0, "page errors: " + errs[0]);
    await p3.close();
  });

  await check(theme, "no console errors or page errors during the whole run", async () => {
    // WebGL/SwiftShader GPU stall warnings are logged as errors by Chromium in some builds; list them but fail on anything else.
    const real = problems.filter((p) => !/GPU stall|swiftshader|WebGL: INVALID_|GL Driver Message/i.test(p));
    assert(real.length === 0, `${real.length} problems, first: ${real[0]}`);
  });
  await page.close();
}

await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok);
console.log(`\nE2E: ${results.length - failed.length}/${results.length} passed in ${((Date.now() - t00) / 1000).toFixed(0)}s`);
for (const f of failed) console.log(`  FAIL [${f.theme}] ${f.name}: ${f.err}`);
process.exit(failed.length ? 1 : 0);
