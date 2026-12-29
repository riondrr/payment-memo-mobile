// Run from the repo root with node tests/amount-confirmation.browser.js.
// Open the printed URL. A temporary origin and synthetic data isolate this test.
const fs = require("node:fs");
const http = require("node:http");

async function run() {
  const frame = document.querySelector("iframe");
  const get = selector => frame.contentDocument.querySelector(selector);
  const check = (ok, title) => {
    if (!ok) throw new Error(title);
    document.querySelector("pre").textContent += "✓ " + title + "\n";
  };
  const open = (theme = "light") => new Promise(resolve => {
    frame.onload = () => requestAnimationFrame(() => resolve());
    frame.src = "/" + theme;
  });
  const key = "notion-payment-notes-v1";
  const saved = () => JSON.parse(localStorage.getItem(key)).months[1].items[0];
  const box = () => get('.entry input[type="checkbox"]');
  const amount = () => get('[data-series-id="visa"] .amount-input');
  const value = selector => Number(get(selector).textContent.replace(/\D/g, ""));
  function type(text) {
    const input = amount();
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function finish() {
    const input = amount();
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.blur();
  }
  localStorage.setItem(key, JSON.stringify({
    activeMonth: "2026-06", schemaVersion: 17, monthStartDay: 25,
    months: [
      { id: "2026-05", items: [{ id: "rent", paymentType: "direct", content: "家賃", amount: "100" }] },
      { id: "2026-06", items: [{ id: "visa", paymentType: "card", paymentMethod: "テストカード",
        content: "テスト明細", debitDate: "2026-06-10", amount: "", paid: false }] }
    ]
  }));
  await open();
  check(get("#monthTabs select").value === "2026-05" &&
    get("#periodRangeLabel").textContent === "集計期間 2026/5/25〜2026/6/24", "起動時は今日を含む集計月");
  get("#monthTabs button:last-child").click();
  get("#calendarViewButton").click();
  frame.contentWindow.dispatchEvent(new Event("pageshow"));
  check(get("#monthTabs select").value === "2026-06" && !get("#calendarView").hidden, "復帰時は手動選択した月と表示を維持");
  await open();
  check(get("#monthTabs select").value === "2026-05" && !get("#listView").hidden, "再読み込みで今日の一覧へ戻る");
  check(get('[data-series-id="rent"]') && !get('[data-series-id="rent"] input[type=checkbox]') &&
    box()?.disabled && !box().checked, "カードのみ表示・空欄は無効");
  type("4321");
  const label = box().labels[0];
  check(!box().disabled && label.textContent.includes("金額確定") &&
    box().getAttribute("aria-label").includes("テストカード"), "入力直後のラベルと読み上げ名");
  finish();
  check(label.isConnected, "金額欄から離れてもタップ先が残る");
  label.click();
  check(saved().amountConfirmed && saved().amount === "4321" && !saved().paid &&
    value("#unpaidAmount") === 4421 && value("#totalAmount") === 4421, "1タップで元の月に保存・未払い維持");
  await open();
  check(box().checked && amount().value === "4,321", "再読み込み後も確定");
  type("");
  type("4321");
  finish();
  check(saved().amountConfirmed && box().checked, "保存前に元の金額に戻すと確定維持");
  type("8900");
  check(!box().checked && saved().amountConfirmed, "入力途中は表示だけ解除");
  finish();
  check(!saved().amountConfirmed && value("#totalAmount") === 9000 &&
    amount().value === "8,900", "変更時は未確定・合計再計算");
  box().click();
  get("#calendarViewButton").click();
  get(".calendar-event").click();
  get('[data-day-action="paid"]').click();
  get("#closeDaySheetButton").click();
  get("#listViewButton").click();
  check(box().checked && saved().paid && value("#unpaidAmount") === 100 &&
    get("#paidCount").textContent === "1 / 2", "カレンダーからの支払い操作と独立");
  box().click();
  await open();
  check(!box().checked && saved().paid, "手動解除を保存・支払い済み維持");
  type("0");
  finish();
  box().click();
  check(saved().amountConfirmed && saved().amount === "0", "0円を確定可能");
  type("");
  finish();
  check(box().disabled && !saved().amountConfirmed && saved().paid, "空欄で解除・支払い済み維持");
  for (const theme of ["dark", "light"]) {
    for (const width of [320, 393]) {
      frame.width = width;
      await open(theme);
      for (const mode of ["通常", "並べ替え"]) {
        if (mode === "並べ替え") get("#reorderButton").click();
        const rect = box().labels[0].getBoundingClientRect();
        const input = amount().getBoundingClientRect();
        const root = frame.contentDocument.documentElement;
        check(rect.top >= input.bottom - 1 && rect.height >= 44 && rect.right <= root.clientWidth &&
          root.scrollWidth === root.clientWidth, theme + " " + width + "px " + mode + "・配置と操作領域");
      }
    }
  }
  document.querySelector("pre").textContent += "PASS";
}

const html = fs.readFileSync("index.html", "utf8")
  .replace(/<script\s+src="https:\/\/unpkg.com[^]*?<\/script>/, "")
  // Keep the fixture's May 25–June 24 period open regardless of the test date.
  .replace('<script src="app-config.js"></script>', `<script>
    window.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [2026, 5, 10, 12])); }
      static now() { return new this().getTime(); }
    };
  </script>`)
  .replace('if ("serviceWorker" in navigator', 'if (false && "serviceWorker" in navigator');
const server = http.createServer((req, res) => {
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (req.url === "/test") {
    res.end(`<!doctype html><meta charset="utf-8"><pre></pre><iframe width="393" height="852"></iframe>
      <script>(${run})().catch(e => document.querySelector("pre").textContent += "FAIL " + e + "\\n" + e.stack)</script>`);
  } else if (req.url === "/light" || req.url === "/dark") {
    res.end(html.replace("@media (prefers-color-scheme: dark)", req.url === "/dark" ? "@media all" : "@media not all"));
  } else res.writeHead(404).end();
});
server.listen(0, "127.0.0.1", () => console.log("http://127.0.0.1:" + server.address().port + "/test"));
