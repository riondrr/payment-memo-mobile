const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");

function functionSource(name) {
  const marker = `function ${name}(`;
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, `${name} must exist`);
  const bodyStart = html.indexOf(") {", start) + 2;
  assert.notEqual(bodyStart, 1, `${name} body must exist`);
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = bodyStart; index < html.length; index += 1) {
    const character = html[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = "";
      continue;
    }
    if (["'", '"', "`"].includes(character)) {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}") depth -= 1;
    if (depth === 0) return html.slice(start, index + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

const context = vm.createContext({
  Date,
  String,
  Number,
  Boolean,
  seed: { activeMonth: "2026-05" },
  unassignedAccount: "引落口座未設定"
});
vm.runInContext(
  [
    "normalizePaymentType",
    "normalizeDebitDay",
    "normalizeDebitScheduleType",
    "normalizeDebitWeek",
    "normalizeDebitWeekday",
    "normalizeBillingCycleMonths",
    "normalizeBillingStartMonth",
    "normalizePaymentMethodDefaults",
    "normalizeDateValue",
    "dayFromDate",
    "dateFromParts",
    "addDaysToDate",
    "dateFromMonthAndDay",
    "dateFromMonthWeekday",
    "moveWeekendDateToMonday",
    "debitDateFromSchedule",
    "applyPaymentMethodDebitSchedule"
  ].map(functionSource).join("\n"),
  context
);

function scheduled(monthId, value) {
  context.monthId = monthId;
  context.schedule = value;
  return vm.runInContext("debitDateFromSchedule(monthId, schedule)", context);
}

assert.equal(scheduled("2026-06", { debitScheduleType: "day", debitDay: 27 }), "2026-06-27");
assert.equal(scheduled("2026-06", {
  debitScheduleType: "day",
  debitDay: 27,
  moveWeekendToMonday: true
}), "2026-06-29");
assert.equal(scheduled("2027-01", {
  debitScheduleType: "day",
  debitDay: 31,
  moveWeekendToMonday: true
}), "2027-02-01");
assert.equal(scheduled("2026-11", {
  debitScheduleType: "weekday",
  debitWeek: 2,
  debitWeekday: 1
}), "2026-11-09");
assert.equal(scheduled("2026-11", {
  debitScheduleType: "weekday",
  debitWeek: "last",
  debitWeekday: 5
}), "2026-11-27");
assert.equal(scheduled("2026-11", {
  debitScheduleType: "weekday",
  debitWeek: "last",
  debitWeekday: 6,
  moveWeekendToMonday: true
}), "2026-11-30");

context.method = {
  id: "card-a",
  defaults: {
    debitAccount: "口座A",
    paymentType: "card",
    paymentMethod: "カードA",
    debitScheduleType: "day",
    debitDay: 31,
    moveWeekendToMonday: true,
    billingCycleMonths: 1,
    billingStartMonth: "2027-01"
  }
};
context.months = [
  {
    id: "2027-01",
    items: [{ id: "jan", seriesId: "card-a", debitDate: "", debitDay: null, debitDateOverride: true }]
  },
  {
    id: "2027-02",
    items: [
      { id: "feb", seriesId: "card-a", debitDate: "", debitDay: null, debitDateOverride: true },
      { id: "other", seriesId: "other", debitDate: "2027-02-10", debitDay: 10, debitDateOverride: false }
    ]
  }
];
vm.runInContext("applyPaymentMethodDebitSchedule(method, months)", context);
assert.equal(context.months[0].items[0].debitDate, "2027-02-01");
assert.equal(context.months[0].items[0].debitDateOverride, false);
assert.equal(context.months[1].items[0].debitDate, "2027-03-01");
assert.equal(context.months[1].items[1].debitDate, "2027-02-10");

assert.match(html, /<th>引き落とし日<\/th>/);
assert.match(html, /\["day", "日付"\]/);
assert.match(html, /\["weekday", "○週○曜日"\]/);
assert.match(html, /role="switch" aria-checked=/);
assert.match(html, /土日なら週明け:/);
assert.match(html, /applyPaymentMethodDebitSchedule\(method\)/);

console.log("debit schedule tests passed");
