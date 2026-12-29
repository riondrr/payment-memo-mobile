const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

// Run the app's state and functions without DOM initialization or real storage.
const html = fs.readFileSync("index.html", "utf8");
const start = html.indexOf("const unassignedAccount =");
const mount = html.indexOf("const tabs = document.", start);
const functions = html.indexOf("function loadState(", mount);
const end = html.indexOf("</script>", functions);
assert.ok(start >= 0 && start < mount && mount < functions && functions < end);
const source = new vm.Script(html.slice(start, mount) + html.slice(functions, end));
const card = { id: "visa", paymentType: "card", paymentMethod: "Visa", content: "料金",
  amount: "4321", amountConfirmed: true, paid: true };

function app() {
  const data = new Map();
  const ctx = vm.createContext({ window: {}, crypto: webcrypto, structuredClone,
    localStorage: { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) } });
  source.runInContext(ctx);
  ctx.renderIntegrationStatus = ctx.render = ctx.closeSheet = ctx.renderTrash = () => {};
  return ctx;
}

test("only explicit confirmation on a nonempty card amount survives normalization", () => {
  const { normalizeItem } = app();
  for (const [overrides, expected] of [
    [{}, true], [{ amount: "0" }, true], [{ amount: "" }, false],
    [{ amountConfirmed: "false" }, false], [{ paymentType: "direct" }, false]
  ]) assert.equal(normalizeItem({ ...card, ...overrides }).amountConfirmed, expected);
  const old = normalizeItem({ id: "legacy", paymentType: "card", amount: "4,321", paid: true });
  assert.deepEqual([old.amount, old.paid, old.amountConfirmed], ["4321", true, false]);
});

test("confirmation changes neither paid nor unpaid totals, and clears only on numeric change", () => {
  const api = app();
  for (const paid of [true, false]) {
    for (const amountConfirmed of [true, false]) {
      const item = api.normalizeItem({ ...card, paid, amountConfirmed });
      assert.equal(api.calculateUnpaidAmount([item]), paid ? 0 : 4321);
      api.updateInlineField(item, "note", "確認");
      api.updateInlineField(item, "amount", "4,321");
      assert.equal(item.amountConfirmed, amountConfirmed);
      api.updateInlineField(item, "amount", "8,900");
      assert.equal(item.amountConfirmed, false);
      api.updateInlineField(item, "amount", "4321");
      assert.deepEqual([item.amountConfirmed, item.paid], [false, paid]);
    }
  }
});

test("combining card amounts resets confirmation even when both were confirmed", () => {
  const api = app();
  const items = [card, { ...card, id: "second", amount: "144" }].map(item => api.normalizeItem(item));
  const merged = api.mergeCardItemsForMonth(items, "visa", "Visa", [], "2026-05");
  assert.deepEqual([merged.amount, merged.paid, merged.amountConfirmed], ["4465", true, false]);
});

test("month creation, cross-period selection and series edits keep confirmations scoped", () => {
  const api = app();
  api.replaceState({ schemaVersion: 17, monthStartDay: 25, activeMonth: "2026-05", months: [
    { id: "2026-05", items: [{ ...card, debitDate: "2026-05-26" }] },
    { id: "2026-06", items: [{ ...card, id: "june", seriesId: card.id, debitDate: "2026-06-10" }] }
  ] });
  const entries = api.entriesForMonthPeriod("2026-05");
  assert.equal(entries.length, 2);
  const june = entries.find(entry => entry.sourceMonth.id === "2026-06").item;
  assert.equal(api.itemsForNewMonth("2026-07")[0].amountConfirmed, false);
  api.updateInlineField(june, "debitDate", "06/26", "2026-06");
  assert.equal(api.entriesForMonthPeriod("2026-06")[0].item, june);
  assert.equal(june.amountConfirmed, true);
  api.updateInlineField(june, "amount", "");
  assert.equal(june.amountConfirmed, false);
  const may = api.currentMonth().items[0];
  assert.equal(may.amountConfirmed, true);
  api.commitExistingEntryEdit(june, { paymentType: "direct", content: "料金" }, "", "2026-06");
  assert.equal(may.amountConfirmed, false);
  assert.equal(may.paid, true);
  api.commitExistingEntryEdit(june, { paymentType: "card", paymentMethod: "Visa", content: "料金" }, "", "2026-06");
  assert.equal(may.amountConfirmed, false);
});

test("JSON, local storage, cloud payload and deleted-item restoration preserve both states", async () => {
  for (const amountConfirmed of [true, false]) {
    const api = app();
    const item = { ...card, amountConfirmed };
    api.replaceState({ schemaVersion: 17, activeMonth: "2026-05", months: [{ id: "2026-05", items: [] }],
      trash: [{ kind: "item", id: "deleted", monthId: "2026-05", deletedAt: new Date().toISOString(), item }] });
    api.restoreTrashItem("deleted");
    assert.equal(api.loadState().months[0].items[0].amountConfirmed, amountConfirmed);
    api.capture = row => { api.row = row; return {}; };
    vm.runInContext('currentSession = {user:{id:"test"}}; supabaseClient = {from: () => ({upsert: capture})}', api);
    await api.pushStateToCloud();
    const other = app();
    other.replaceState(JSON.parse(JSON.stringify(api.row.state)));
    const restored = other.currentMonth().items[0];
    assert.deepEqual([restored.amount, restored.paid, restored.amountConfirmed], ["4321", true, amountConfirmed]);
  }
});
