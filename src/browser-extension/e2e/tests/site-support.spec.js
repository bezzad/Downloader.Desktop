// What the popup says on a site whose video can't be sniffed off the network (YouTube and the like).
//
// It used to be a dead end for everyone: one hard-coded message saying the site is unsupported. Whether
// that is true depends on the app — with the site-media plugin installed the app downloads the page
// itself — so the extension now asks (/api/can-handle) before deciding what to say, and offers the page
// when the answer is yes (issue #9 follow-up).
const http = require("node:http");
const { test, expect, openPopupFor } = require("../fixtures");

const APP_PORT_RANGE = [15151, 15152, 15153, 15154, 15155];
// 15151 is excluded deliberately (as in the other specs): on a developer's machine the real app is
// usually there, and these tests must never talk to it.
const STUB_PORTS = APP_PORT_RANGE.slice(1);

/** Is anything already answering /ping in the range (i.e. the real app is running here)? */
async function appAnsweringInRange() {
  for (const port of APP_PORT_RANGE) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/ping`, { signal: AbortSignal.timeout(1500) });
      if (res.status > 0) return port;
    } catch { /* nothing there */ }
  }
  return null;
}

/**
 * A stub app that answers /ping and /api/can-handle. `handled` decides which answer it gives, i.e.
 * whether this "install" has a plugin that claims video pages.
 */
function startAppStub({ handled, by, variants, variantsError, adds, canHandleStatus, canHandleFailures = 0, variantsHang = false, stats }) {
  let canHandleCalls = 0;
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/ping")) {
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      res.end("{}");
      return;
    }
    if (req.url.startsWith("/api/variants") && variantsHang) {
      // The site tool taking its time: the connection stays open with no answer.
      if (stats) stats.variants = (stats.variants || 0) + 1;
      return;
    }
    if (req.url.startsWith("/api/can-handle")) {
      canHandleCalls++;
      if (stats) stats.canHandle = canHandleCalls;
      if (canHandleStatus || canHandleCalls <= canHandleFailures) { res.writeHead(canHandleStatus || 503).end(); return; }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ handled, by: handled ? by : null }));
      return;
    }
    if (req.url.startsWith("/api/variants")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ variants: variants || [], error: variantsError || null }));
      return;
    }
    if (req.url.startsWith("/api/add")) {
      // With no cookies captured (nothing is signed in here) the extension uses the GET form, so the
      // add's fields arrive in the query — the POST form is read below for when there are.
      if (req.method === "GET") {
        const q = new URL(req.url, "http://127.0.0.1").searchParams;
        adds?.push(Object.fromEntries(q.entries()));
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "1", name: "video", status: "Running" }));
        return;
      }
      let body = "";
      req.on("data", c => { body += c; });
      req.on("end", () => {
        try { adds?.push(JSON.parse(body || "{}")); } catch { adds?.push({}); }
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "1", name: "video", status: "Running" }));
      });
      return;
    }
    res.writeHead(404).end();
  });
  return new Promise(resolve => {
    let i = 0;
    const tryNext = () => {
      if (i >= STUB_PORTS.length) return resolve(null);
      const port = STUB_PORTS[i++];
      server.listen(port, "127.0.0.1", () => resolve({ server, port }));
    };
    server.on("error", tryNext);
    tryNext();
  });
}

async function setCachedPort(context, port) {
  const [sw] = context.serviceWorkers();
  await sw.evaluate(async p => { await chrome.storage.local.set({ appPort: p }); }, port);
}

/** Serve a stand-in for the site entirely from the mock layer — nothing leaves the machine. */
async function openBlockedSitePage(context) {
  await context.route("https://www.youtube.com/**", route =>
    route.fulfill({ contentType: "text/html", body: "<html><body>a video page</body></html>" }));
  const page = await context.newPage();
  await page.goto("https://www.youtube.com/watch?v=e2e-site-support");
  await page.waitForTimeout(300);
  return page;
}

test("with the plugin installed, the page itself is listed as a downloadable item", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  const app = await startAppStub({ handled: true, by: "Video sites (YouTube and others)" });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    const page = await openBlockedSitePage(context);

    const popup = await openPopupFor(context, extensionId, page);
    // The page is an ITEM, not a notice: one ordinary row with a Download button, and no message at
    // all where the video belongs (the red block of text was the complaint this replaced).
    await expect(popup.locator("#list li")).toHaveCount(1);
    await expect(popup.locator("#list li button.row-action")).toHaveAttribute("title", "Download");
    await expect(popup.locator("#list li .size-line")).toContainText("Video sites");
    await expect(popup.locator("#empty")).toBeHidden();
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});

test("the page row offers the app's qualities, and the pick is what gets sent", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  const adds = [];
  const app = await startAppStub({
    handled: true,
    by: "Video sites (YouTube and others)",
    adds,
    variants: [
      { id: "1080", label: "1080p (≈120 MB)", size: 120000000, default: true, url: null },
      { id: "720", label: "720p (≈60 MB)", size: 60000000, default: false, url: null },
      { id: "audio", label: "Audio only (≈4 MB)", size: 4000000, default: false, url: null }
    ]
  });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    const page = await openBlockedSitePage(context);

    const popup = await openPopupFor(context, extensionId, page);
    const chips = popup.locator("#list li .qband .chip");
    await expect(chips).toHaveCount(3);
    await expect(chips).toHaveText(["1080p", "720p", "Audio"]); // short on the chip…
    expect(await chips.evaluateAll(els => els.map(e => e.title)))
      .toEqual(["1080p (≈120 MB)", "720p (≈60 MB)", "Audio only (≈4 MB)"]); // …full in the tooltip

    // What most people are after on a music video is the audio — so the pick has to survive the send.
    await chips.nth(2).click();
    await popup.locator("#list li button.row-action").click();
    await expect(popup.locator("#list li button.row-action")).toHaveAttribute("title", "Sent");
    expect(adds.length).toBe(1);
    expect(adds[0].variantId).toBe("audio");
    expect(adds[0].url).toContain("youtube.com/watch");
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});

test("without the plugin, the message names the plugin and never says to sign in", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  const app = await startAppStub({ handled: false });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    const page = await openBlockedSitePage(context);

    const popup = await openPopupFor(context, extensionId, page);
    await expect(popup.locator("#empty")).toBeVisible();
    await expect(popup.locator("#empty")).toHaveClass(/unsupported/);
    const text = await popup.locator("#empty").textContent();
    expect(text).toContain("Video sites (YouTube and others)");
    expect(text).toContain("Settings");
    // The people who saw the old wording were already signed in; repeating it sent them nowhere.
    expect(text).not.toMatch(/sign in|signed in/i);
    await expect(popup.locator("#empty button")).toHaveCount(0);
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});

test("a failed quality lookup says why on the row instead of silently offering nothing", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  // The real report: a YouTube page offered no picker and no "Audio only", with nothing saying why —
  // the app HAD failed the lookup and said so, and the popup dropped the reason on the floor.
  const reason = "yt-dlp could not read this page (the Deno component isn't installed yet).";
  const app = await startAppStub({
    handled: true,
    by: "Video sites (YouTube and others)",
    variants: [],
    variantsError: reason
  });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    const page = await openBlockedSitePage(context);

    const popup = await openPopupFor(context, extensionId, page);
    await expect(popup.locator("#list li .warn-line")).toHaveText(reason);
    // Still downloadable as a whole page: the reason explains the missing picker, it does not replace
    // the row (the app can still pick a stream itself).
    await expect(popup.locator("#list li button.row-action")).toHaveAttribute("title", "Download");
    await expect(popup.locator("#list li .qband")).toHaveCount(0);
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});

test("slow quality lookups left behind by earlier popups never stop the next popup asking the app", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  // The ROOT CAUSE of "install the plugin" on YouTube with the plugin installed: every popup on a video
  // page starts a quality lookup that runs the site tool, the browser keeps it going after the popup
  // closes, and a browser allows six connections to one host. A few videos later /ping and
  // /api/can-handle could not be sent at all. Reloading until it "worked" was waiting for lookups to end.
  const stats = {};
  const app = await startAppStub({ handled: true, by: "Video sites (YouTube and others)", variantsHang: true, stats });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    await context.route("https://www.youtube.com/**", route =>
      route.fulfill({ contentType: "text/html", body: "<html><body>a video page</body></html>" }));

    for (let i = 1; i <= 8; i++) {
      const page = await context.newPage();
      await page.goto(`https://www.youtube.com/watch?v=e2e-pileup-${i}`);
      const popup = await openPopupFor(context, extensionId, page);
      await expect(popup.locator("#list li button.row-action"), `popup #${i}`).toHaveAttribute("title", "Download");
      await expect.poll(() => stats.variants || 0, { message: `lookup #${i} reached the app` }).toBeGreaterThanOrEqual(i);
      await popup.close();
      await page.close();
    }
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});

test("a can-handle question that got no answer once is asked again, and the page is offered", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  const stats = {};
  const app = await startAppStub({ handled: true, by: "Video sites (YouTube and others)", canHandleFailures: 1, stats });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    const page = await openBlockedSitePage(context);

    const popup = await openPopupFor(context, extensionId, page);
    await expect(popup.locator("#list li button.row-action")).toHaveAttribute("title", "Download");
    await expect(popup.locator("#empty")).toBeHidden();
    expect(stats.canHandle).toBe(2);
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});

test("an app that fails to answer is never reported as a missing plugin", async ({ context, extensionId }) => {
  test.skip(await appAnsweringInRange() !== null, "a real app is listening — its real answer would be used");
  // The real report: the popup told the author to install a plugin they had installed all along, and
  // reloading the page a few times made it work — i.e. the lookup only failed intermittently, and a
  // failure was being presented as a fact about their machine.
  const app = await startAppStub({ handled: false, canHandleStatus: 500 });
  test.skip(!app, "no free port in the app range for the stub");
  try {
    await setCachedPort(context, app.port);
    const page = await openBlockedSitePage(context);

    const popup = await openPopupFor(context, extensionId, page);
    // Wait for the ANSWER, not for the element: #empty is visible from the static HTML with its
    // default text, so reading it once races the render (and the lookup retries before giving up).
    await expect(popup.locator("#empty")).toContainText(/didn't answer/i);
    const text = await popup.locator("#empty").textContent();
    expect(text).not.toMatch(/install/i);
    expect(text).not.toContain("Video sites (YouTube and others)");
    // Amber "we could not ask", not the red of a definite refusal.
    await expect(popup.locator("#empty")).toHaveClass(/unknown/);
    await expect(popup.locator("#empty")).not.toHaveClass(/unsupported/);
  } finally {
    await new Promise(r => { app.server.close(r); app.server.closeAllConnections(); });
  }
});
