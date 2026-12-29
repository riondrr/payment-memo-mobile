const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const start = html.indexOf("const unassignedAccount =");
const mount = html.indexOf("const tabs = document.", start);
const functions = html.indexOf("function loadState(", mount);
const source = new vm.Script(html.slice(start, mount) + html.slice(functions, html.indexOf("</script>", functions)));
const key = "notion-payment-notes-v1";
const session = { user: { id: "test" } };
const userKey = key + ":user:test";
const month = (id, items = []) => ({ id, items });
const record = (props = {}) => ({
  schemaVersion: 17, activeMonth: "2026-08", monthStartDay: 25,
  updatedAt: "2026-08-01T00:00:00Z", months: [month("2026-08")], ...props
});
const bill = {
  id: "payment", seriesId: "visa", debitAccount: "生活費", paymentType: "card",
  paymentMethod: "Visa", content: "電気", amount: "4321", amountConfirmed: true,
  debitDate: "2026-12-10", debitDay: 10, debitDateOverride: true, usedDate: "2026-11-20",
  usagePeriodStart: "2026-11-01", usagePeriodEnd: "2026-11-30", paidDate: "2026-12-09",
  note: "領収書あり", paid: true, billingCycleMonths: 1, billingStartMonth: "2026-08"
};
const trashMonth = (id, date, value) => ({ id, kind: "month", deletedAt: date, month: value });

async function open({ today = "2026-11-30", saved, user, cloud, store = new Map() } = {}) {
  const now = new Date(today + "T00:01:00").getTime();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  if (saved) store.set(key, JSON.stringify(saved));
  if (user) store.set(userKey, JSON.stringify(user));
  const window = {};
  if (cloud) {
    window.APP_CONFIG = { cloudSyncEnabled: true, supabaseUrl: "mock", supabasePublishableKey: "mock" };
    window.supabase = { createClient: () => cloud };
  }
  const api = vm.createContext({ Date: Clock, window, crypto: webcrypto, structuredClone,
    localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) },
    emailInput: {}, clearTimeout, setTimeout });
  source.runInContext(api);
  api.render = api.renderIntegrationStatus = () => {};
  api.handleSyncError = error => { api.syncError = error; };
  await api.setupCloudSync();
  assert.equal(api.syncError, cloud?.error);
  return { api, state: vm.runInContext("state", api), store };
}

function mockCloud(data) {
  return {
    data, reads: 0, writes: 0,
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: callback => callback("INITIAL_SESSION", session)
    },
    from() { return this; },
    select() { return this; },
    eq() { return this; },
    async maybeSingle() { this.reads++; return { data: this.data, error: this.error }; },
    async upsert(row) { this.writes++; this.data = structuredClone(row); return {}; }
  };
}

test("launch selects the local day’s period, including year, leap and short month boundaries", async () => {
  for (const [today, day, expected, end] of [
    ["2026-11-24", 25, "2026-10", "2026-11"], ["2026-11-25", 25, "2026-11", "2026-12"],
    ["2026-11-30", 25, "2026-11", "2026-12"], ["2026-12-24", 25, "2026-11", "2026-12"],
    ["2026-12-25", 25, "2026-12", "2027-01"], ["2027-01-01", 25, "2026-12", "2027-01"],
    ["2027-02-28", 31, "2027-02", "2027-03"], ["2028-02-28", 31, "2028-01", "2028-02"],
    ["2028-02-29", 31, "2028-02", "2028-03"], ["2026-11-30", undefined, "2026-11", "2026-11"],
    ["2026-11-01", 1, "2026-11", "2026-11"]
  ]) {
    const { state } = await open({ today, saved: record({ monthStartDay: day }) });
    assert.equal(state.activeMonth, expected, today);
    assert.deepEqual(Array.from(state.months, m => m.id), [...new Set(["2026-08", expected, end])]);
  }
});

test("a fresh account starts in the current month with its original templates", async () => {
  const { state } = await open();
  assert.equal(state.activeMonth, "2026-11");
  assert.equal(state.months.length, 1);
  assert.ok(state.months[0].items.length);
  assert.ok(state.months[0].items.every(item => item.billingStartMonth === "2026-11"));
});

test("restore the newest whole month, retain unrelated trash, and create the other month only once", async () => {
  const trash = [
    trashMonth("older", "2026-11-15", month("2026-12")),
    trashMonth("newest", "2026-11-20", month("2026-12", [bill])),
    trashMonth("expired", "2026-09-01", month("2026-11", [{ ...bill, id: "expired" }])),
    { id: "separate", kind: "item", monthId: "2026-11", item: bill, deletedAt: "2026-11-19" }
  ];
  const { api, state, store } = await open({ saved: record({ trash }) });
  assert.equal(state.activeMonth, "2026-11");
  assert.deepEqual(structuredClone(state.months[2].items), [bill]);
  assert.deepEqual(Array.from(state.trash, e => e.id), ["older", "separate"]);
  const created = state.months[1].items[0];
  assert.ok(created.id !== bill.id && created.id !== "expired");
  assert.deepEqual([created.seriesId, created.amount, created.paid, created.amountConfirmed], ["visa", "", false, false]);
  assert.deepEqual(Array.from(api.entriesForMonthPeriod("2026-11"), e => e.item.id), [bill.id]);
  const snapshot = store.get(key);
  const again = await open({ store });
  assert.equal(store.get(key), snapshot);
  assert.deepEqual(structuredClone(again.state.months), structuredClone(state.months));
});

test("both deleted months are restored without touching unrelated months", async () => {
  const first = { ...bill, id: "nov", debitDate: "2026-11-26", amount: "700" };
  const saved = record({ trash: [
    trashMonth("nov", "2026-11-28", month("2026-11", [first])),
    trashMonth("dec", "2026-11-29", month("2026-12", [bill])),
    trashMonth("aug", "2026-11-28", month("2026-08", [first]))
  ] });
  const { api, state } = await open({ saved });
  assert.deepEqual(Array.from(api.entriesForMonthPeriod("2026-11"), e => e.item.amount), ["700", "4321"]);
  assert.equal(state.months[0].items.length, 0);
  assert.deepEqual(Array.from(state.trash, e => e.id), ["aug"]);
});

test("newer cloud settings win before auto-creation, and normal sync preserves navigation", async () => {
  const cloud = mockCloud({ state: record({
    trash: [trashMonth("dec", "2026-11-29", month("2026-12", [bill]))]
  }), updated_at: "2026-11-29T00:00:00Z" });
  const { state, api, store } = await open({ user: record({ monthStartDay: 1 }), cloud });
  assert.equal(cloud.reads, 1);
  assert.equal(cloud.writes, 1);
  assert.equal(state.activeMonth, "2026-11");
  assert.deepEqual(cloud.data.state.months[2].items, [bill]);
  assert.equal(cloud.data.state.trash.length, 0);
  assert.equal(store.has(key), false);
  await open({ store, cloud });
  assert.equal(cloud.writes, 1);
  state.activeMonth = "2026-08";
  cloud.data.updated_at = "2026-12-01T00:00:00Z";
  cloud.data.state.months[2].items[0].amount = "1500";
  await api.syncState();
  assert.equal(state.activeMonth, "2026-08");
  assert.equal(state.months[2].items[0].amount, "1500");
});

test("a temporary anonymous view cannot replace an existing account's remote data", async () => {
  const cloud = mockCloud({ state: record({ months: [month("2026-11"), month("2026-12", [bill])] }),
    updated_at: "2026-11-01T00:00:00Z" });
  const saved = record({ updatedAt: "2026-11-29T00:00:00Z" });
  const { state, store } = await open({ saved, cloud });
  assert.equal(cloud.writes, 0);
  assert.equal(store.get(key), JSON.stringify(saved));
  assert.equal(state.months[1].items[0].amount, "4321");
});

test("retry after an offline launch uses the cloud period once, then respects manual navigation", async () => {
  const cloud = mockCloud({ state: record({ months: [month("2026-08"), month("2026-11"), month("2026-12", [bill])] }),
    updated_at: "2026-12-02T00:00:00Z" });
  cloud.error = new Error("offline");
  const { state, api, store } = await open({ today: "2026-12-03", cloud });
  assert.equal(state.activeMonth, "2026-12");
  assert.equal(store.has(userKey), false);
  assert.equal(cloud.writes, 0);
  delete cloud.error;
  await api.syncState();
  assert.equal(state.activeMonth, "2026-11");
  state.activeMonth = "2026-08";
  await api.activateSession(session, { refresh: true });
  assert.equal(state.activeMonth, "2026-08");
  assert.equal(cloud.writes, 0);
});

test("matching cloud and local records that need new months are saved once across launches", async () => {
  const user = record({ months: [month("2026-08", [{ ...bill, debitDate: "2026-08-10" }])] });
  const cloud = mockCloud({ state: user, updated_at: user.updatedAt });
  const { store } = await open({ user, cloud });
  assert.equal(cloud.writes, 1);
  assert.deepEqual(cloud.data.state.months.map(m => m.id), ["2026-08", "2026-11", "2026-12"]);
  const snapshot = store.get(userKey);
  await open({ store, cloud });
  assert.equal(cloud.writes, 1);
  assert.equal(store.get(userKey), snapshot);
});
