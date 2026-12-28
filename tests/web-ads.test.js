const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const start = html.indexOf("setupWebAds(document.currentScript");
const end = html.indexOf("</script>", start);
assert.ok(start > html.indexOf("setupCloudSync();") && end > start);
const source = html.slice(start, end);
const initialCheck = html.slice(html.indexOf("const adOrigin ="), html.indexOf("setupCloudSync();"));
const production = "https://payment-memo-mobile.pages.dev/";
const defaults = vm.runInNewContext(fs.readFileSync("app-config.js", "utf8"), { window: {} });
const id = "997754c156923bebb28f7dd863bf3319";

function load({ url = production, initialPageUrl = url, width = 390, config, online = true, readyState = "loading" } = {}) {
  const events = {};
  const slot = {
    dataset: {}, clientWidth: width, inert: true,
    classList: { toggle(name, value) { slot[name] = value; } }
  };
  const children = [];
  const listen = (name, fn) => { events[name] = fn; };
  const banner = {
    parentElement: slot, addEventListener: listen,
    querySelectorAll: () => children.filter(el => ["IMG", "IFRAME"].includes(el.tagName)),
    appendChild(element) {
      if (element.tagName === "SCRIPT") {
        assert.equal(children[0].dataset.admaxId, id);
        assert.deepEqual(structuredClone(context.window.admaxads), [{ admax_id: id, type: "banner" }]);
      }
      children.push(element);
    }
  };
  const observer = name => class {
    constructor(fn) { events[name] = fn; }
    observe() {}
    disconnect() {}
  };
  const context = vm.createContext({
    config: { ...defaults, ...config }, location: new URL(initialPageUrl),
    navigator: { onLine: online }, window: { addEventListener: listen },
    MutationObserver: observer("mutate"), ResizeObserver: observer("resize"),
    getComputedStyle: node => ({ visibility: "visible", ...node.style }),
    document: {
      readyState, currentScript: { parentElement: banner },
      createElement: tag => ({ tagName: tag.toUpperCase(), style: {}, dataset: {} })
    }
  });
  vm.runInContext(initialCheck, context);
  context.location = new URL(url);
  vm.runInContext(source, context);
  return { context, slot, banner, children, events };
}

test("only the clean production page can request a live banner", () => {
  for (const options of [
    { config: { ninjaAdMaxBannerId: "" } }, { config: { ninjaAdMaxBannerId: '"><script>' } },
    { config: { webAdsEnabled: false } }, { config: { webAdsProvider: "unknown" } },
    { width: 319 }, { online: false }, { readyState: "complete" },
    { initialPageUrl: production + "?code=removed" },
    ...["file:///index.html", "http://localhost:4173", "http://127.0.0.1", "http://[::1]",
      "http://192.168.0.2:4173", "https://preview.payment-memo-mobile.pages.dev/",
      production.replace("https:", "http:"), production + "?code=test", production + "#access_token=test",
      production + "reset", production + "?ad=mock"].map(url => ({ url }))
  ]) {
    const { slot, children, context } = load(options);
    assert.equal(slot.inert, true);
    assert.equal(children.length, 0);
    assert.equal(context.window.admaxads, undefined, JSON.stringify(options));
  }
});

test("one official async banner and loader per page, even at exactly 320px", () => {
  for (const url of [production, production + "index.html"]) {
    const { context, banner, slot, children } = load({ url, width: 320 });
    context.setupWebAds(banner);
    assert.equal(children.length, 2);
    const [placement, loader] = children;
    assert.equal(placement.tagName, "DIV");
    assert.equal(placement.className, "admax-ads");
    assert.equal(placement.dataset.admaxId, id);
    assert.equal(placement.style.display, "inline-block");
    assert.deepEqual(structuredClone(context.window.admaxads), [{ admax_id: id, type: "banner" }]);
    assert.equal(loader.tagName, "SCRIPT");
    assert.equal(loader.type, "text/javascript");
    assert.equal(loader.charset, "utf-8");
    assert.equal(loader.src, "https://adm.shinobi.jp/st/t.js");
    assert.equal(loader.async, true);
    assert.equal(slot.ready, false);
    loader.onerror();
    assert.equal(slot.hidden, true);
  }
});

test("local and preview mock mode never queues a live ad", () => {
  for (const url of ["http://localhost:4173/?ad=mock", "https://preview.payment-memo-mobile.pages.dev/?ad=mock"]) {
    const { children, context } = load({ url });
    assert.equal(children.length, 1);
    assert.match(children[0].srcdoc, /模擬広告/);
    assert.equal(context.window.admaxads, undefined);
  }
});

test("late, hidden, empty, resized and offline banners use the same slot", () => {
  const { slot, banner, children, events, context } = load();
  const frame = {
    tagName: "IFRAME", parentElement: banner, style: {}, src: "about:blank",
    getBoundingClientRect() { return { width: 320, height: this.height }; },
    hasAttribute: () => false, getAttribute() { return this.src; }, height: 50
  };
  children.push(frame);
  const check = (event, expected) => {
    events[event]();
    assert.equal(slot.ready, expected, event);
    assert.equal(slot.inert, !expected);
  };
  check("mutate", false);
  frame.src = null;
  frame.contentDocument = { body: { children: [] } };
  check("mutate", false);
  frame.contentDocument.body.children.push({
    getBoundingClientRect: () => ({ width: 320, height: 50 }), style: {}
  });
  check("load", true);
  frame.src = "about:blank";
  check("mutate", true);
  frame.contentDocument = null;
  check("mutate", false);
  frame.src = "https://example.org/banner";
  check("mutate", true);
  for (const style of [{ visibility: "hidden" }, { display: "none" }, { opacity: "0" }]) {
    frame.style = style;
    check("mutate", false);
  }
  frame.style = {};
  frame.height = 0;
  check("resize", false);
  frame.height = 50;
  check("resize", true);
  slot.clientWidth = 319;
  check("resize", false);
  slot.clientWidth = 393;
  check("resize", true);
  context.navigator.onLine = false;
  check("offline", false);
  context.navigator.onLine = true;
  check("online", true);
  check("pageshow", true);
  children.pop();
  check("mutate", false);
  assert.equal(context.window.admaxads.length, 1);
});
