// Run with node tests/web-ads.browser.js and open the printed loopback URL.
// The app, storage and fake asynchronous provider all run on a temporary origin.
const fs = require("node:fs");
const http = require("node:http");

async function run() {
  const log = document.querySelector("pre");
  const frame = document.querySelector("iframe");
  const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const check = (ok, label) => {
    if (!ok) throw new Error(label);
    log.textContent += "✓ " + label + "\n";
  };
  async function open(path, width, height) {
    frame.width = width;
    frame.height = height;
    await new Promise(resolve => { frame.onload = resolve; frame.src = path; });
    await settle();
  }

  await open("/", 393, 852);
  const registration = await navigator.serviceWorker.ready;
  const cached = await caches.match("/");
  check(cached && (await cached.text()).includes('id="adSlot"') &&
    (await caches.keys()).includes("payment-notes-v44"), "PWA・更新後のHTMLをキャッシュ");
  const doc = frame.contentDocument;
  const get = selector => doc.querySelector(selector);
  const slot = get("#adSlot");
  const banner = get(".admax-ads");
  const loader = get(".ad-banner script[src]");
  check(banner && banner.dataset.admaxId === "997754c156923bebb28f7dd863bf3319" &&
    banner.style.display === "inline-block" && loader.async && loader.charset === "utf-8" &&
    frame.contentWindow.mockQueued, "公式非同期タグ・広告枠とキューを登録してから読み込み");
  const ad = get(".ad-banner iframe");
  const rect = node => node.getBoundingClientRect();
  const fits = () => doc.documentElement.scrollWidth === doc.documentElement.clientWidth;
  const empty = () => rect(slot).height === 0 && slot.inert &&
    frame.contentWindow.getComputedStyle(slot, "::before").content === "none";
  const layout = selector => {
    const box = rect(ad);
    return rect(slot).height === 84 && box.width === 320 && box.height === 50 &&
      box.top - rect(get(selector)).bottom >= 34 && Math.abs(box.left + 160 - frame.width / 2) <= 0.5 &&
      frame.contentWindow.getComputedStyle(slot).backgroundColor === "rgba(0, 0, 0, 0)" && fits();
  };
  check(layout("#entryList"), "393×852 一覧・中央揃え・重なり0px");
  const top = rect(ad).top;
  frame.contentWindow.scrollTo(0, 400);
  check(top - rect(ad).top === 400, "スクロールに追従しない");
  const amount = get(".amount-input");
  amount.focus();
  amount.value = "12345";
  amount.dispatchEvent(new Event("input"));
  frame.height = 430;
  await settle();
  check(doc.activeElement === amount && amount.value === "12,345" && rect(amount).bottom < rect(ad).top, "金額入力・表示高さ縮小");
  amount.blur();
  if (!get(".check").textContent) get(".check").click();
  const saved = () => localStorage.getItem("notion-payment-notes-v1");
  const before = saved();
  frame.height = 852;
  for (const [property, value] of [["display", "none"], ["height", "0px"], ["visibility", "hidden"], ["opacity", "0"]]) {
    const old = ad.style[property];
    ad.style[property] = value;
    await settle();
    check(empty(), property + "=" + value + " 余白0px");
    ad.style[property] = old;
    await settle();
  }
  ad.remove();
  banner.append("  \n ");
  await settle();
  check(empty(), "空白のみ・余白0px");
  const blank = document.createElement("iframe");
  blank.style.cssText = "width:320px;height:50px;border:0";
  banner.append(blank);
  await settle();
  check(empty(), "空iframe・余白0px");
  // AdMax writes HTML into an iframe with no src or srcdoc.
  const inner = blank.contentDocument;
  inner.open();
  inner.write('<!doctype html><body style="margin:0"><div style="width:320px;height:50px">Mock ad</div></body>');
  inner.close();
  await settle();
  check(rect(slot).height === 84 && !slot.inert && !blank.hasAttribute("src"), "URLなしのiframeに直接書き込まれた広告を表示");
  get("#calendarViewButton").click();
  await settle();
  check(rect(slot).height === 84 && rect(blank).top - rect(get("#calendarView")).bottom >= 34,
    "カレンダー末尾にも直接書き込み広告を表示");
  get("#listViewButton").click();
  inner.body.replaceChildren();
  await settle();
  check(empty(), "iframeの内容を消したら余白0px");
  const pixel = inner.createElement("div");
  pixel.style.cssText = "width:1px;height:1px";
  inner.body.append(pixel);
  await settle();
  check(empty(), "1pxの計測用要素だけなら余白0px");
  const creative = inner.createElement("div");
  creative.style.cssText = "width:320px;height:50px;display:none";
  inner.body.append(creative);
  await settle();
  check(empty(), "非表示の内容だけなら余白0px");
  creative.style.display = "block";
  await settle();
  check(rect(slot).height === 84 && !slot.inert, "iframe内部の遅延表示を検知");
  blank.replaceWith(ad);
  await settle();
  check(layout("#entryList") && before === saved(), "遅延配信・保存内容不変");
  for (const width of [319, 320, 852, 393]) {
    frame.width = width;
    frame.height = width === 852 ? 393 : 852;
    await settle();
    check(width < 320 ? empty() && fits() : layout("#entryList"), width + "px 回転・幅変更");
  }
  for (let i = 0; i < 20; i++) {
    get(i % 2 ? "#monthTabs button:first-child" : "#monthTabs button:last-child").click();
    get(i % 2 ? "#listViewButton" : "#calendarViewButton").click();
    if (!layout(i % 2 ? "#entryList" : "#calendarView")) throw new Error("表示切替 " + i);
  }
  frame.contentWindow.dispatchEvent(new Event("pageshow"));
  await settle();
  check(get(".ad-banner iframe") === ad && doc.querySelectorAll("#adSlot").length === 1 &&
    doc.querySelectorAll(".admax-ads").length === 1 && frame.contentWindow.mockLoads === 1, "月変更20回・表示切替20回・復帰で同じ1枠");
  const snapshot = saved();
  await open("/", 393, 852);
  check(saved() === snapshot && frame.contentDocument.querySelector(".amount-input").value === "12,345" &&
    frame.contentDocument.querySelector(".check").textContent === "✓", "再読み込み後も金額・支払い状態・保存内容が一致");
  await open("/?code=test", 393, 852);
  check(!frame.contentWindow.mockLoads && !frame.contentDocument.querySelector(".ad-banner script[src]"), "認証URLで読み込みなし");
  await open("/", 319, 852);
  check(!frame.contentWindow.mockLoads && !frame.contentDocument.querySelector(".ad-banner script[src]"), "初期幅319pxで読み込みなし");
  await open("/index.html", 393, 852);
  check(frame.contentDocument.querySelector("#adSlot").hidden && frame.contentDocument.querySelector(".amount-input"), "配信失敗後もアプリを表示");
  for (const theme of ["light", "dark"]) {
    await open("/" + theme + "?ad=mock", 393, 852);
    const mockSlot = frame.contentDocument.querySelector("#adSlot");
    check(rect(mockSlot).height === 84 && mockSlot.querySelector('iframe[title="模擬広告"]') &&
      frame.contentWindow.getComputedStyle(mockSlot).backgroundColor === "rgba(0, 0, 0, 0)" &&
      !frame.contentWindow.mockLoads, theme + " 模擬広告・外枠の背景は透明");
  }
  await registration.unregister();
  await caches.delete("payment-notes-v44");
  log.textContent += "PASS";
}

const server = http.createServer((req, res) => {
  const path = new URL(req.url, origin).pathname;
  res.setHeader("Content-Security-Policy", "default-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self'");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (path === "/test") {
    res.end(`<!doctype html><meta charset="utf-8"><pre></pre><iframe></iframe>
      <script>(${run})().catch(e => document.querySelector('pre').textContent += e.stack)</script>`);
  } else if (["/", "/index.html", "/dark", "/light"].includes(path)) {
    let html = fs.readFileSync("index.html", "utf8")
      .replace(/<script\s+src="https:\/\/unpkg.com[^]*?<\/script>/, "");
    if (path === "/dark" || path === "/light") {
      html = html.replace("@media (prefers-color-scheme: dark)", path === "/dark" ? "@media all" : "@media not all");
    } else {
      html = html.replace('const adOrigin = "https://payment-memo-mobile.pages.dev"', `const adOrigin = "${origin}"`)
        .replace("https://adm.shinobi.jp/st/t.js", origin + (path === "/" ? "/mock/" : "/error/"));
    }
    res.end(html);
  } else if (["/sw.js", "/manifest.json", "/icon.svg"].includes(path)) {
    const types = { "/sw.js": "text/javascript", "/manifest.json": "application/json", "/icon.svg": "image/svg+xml" };
    res.setHeader("Content-Type", types[path]);
    res.end(fs.readFileSync("." + path));
  } else if (path === "/app-config.js") {
    res.setHeader("Content-Type", "text/javascript");
    res.end(fs.readFileSync("app-config.js", "utf8") + "\nwindow.APP_CONFIG.cloudSyncEnabled = false;");
  } else if (path.startsWith("/mock/")) {
    res.setHeader("Content-Type", "text/javascript");
    res.end(`window.mockLoads = (window.mockLoads || 0) + 1;
      const placement = document.querySelector(".admax-ads");
      const queue = window.admaxads;
      window.mockQueued = placement && queue?.length === 1 && queue[0].type === "banner" &&
        queue[0].admax_id === placement.dataset.admaxId;
      if (window.mockQueued) {
        const creative = document.createElement("iframe");
        creative.style.cssText = "width:320px;height:50px;border:0";
        creative.srcdoc = "Mock banner";
        placement.appendChild(creative);
      }`);
  } else {
    res.writeHead(404).end();
  }
});
let origin;
server.listen(0, "127.0.0.1", () => {
  origin = "http://127.0.0.1:" + server.address().port;
  console.log(origin + "/test");
});
