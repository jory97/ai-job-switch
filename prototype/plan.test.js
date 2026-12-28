const test = require("node:test");
const assert = require("node:assert/strict");
const { toDay, fromDay, paidUntil, expandJob, cancelDay, planService, buildIcs } = require("./plan.js");

const { CATALOG, NEEDS, recommend } = require("./services.js");

const job = (id, start, end) => ({ id, start: toDay(start), end: toDay(end) });
const dates = days => days.map(fromDay);

test("相近的案子共用一次月費", () => {
  const p = planService({ price: 650 }, [job("a", "2027-01-05", "2027-01-10"), job("b", "2027-01-28", "2027-02-03"), job("c", "2027-03-20", "2027-03-25")]);
  assert.deepEqual(p.runs.map(r => dates(r.payments)), [["2027-01-05"], ["2027-03-20"]]);
  assert.equal(fromDay(p.runs[0].end), "2027-02-04");
  assert.equal(p.cost, 1300);
  assert.equal(p.keepCost, 1950);
  assert.deepEqual(p.shares, { a: 300, b: 350, c: 650 }); // 6 天與 7 天分攤
});

test("超過一個月的案子連續付款，不會關掉重開", () => {
  const p = planService({ price: 100 }, [job("a", "2027-01-31", "2027-03-15")]);
  assert.deepEqual(p.runs.map(r => dates(r.payments)), [["2027-01-31", "2027-02-28"]]);
  assert.equal(fromDay(p.runs[0].end), "2027-03-30");
});

test("已付費的期間不再付錢", () => {
  const p = planService({ price: 100, paidUntil: toDay("2027-01-15") }, [job("a", "2027-01-05", "2027-01-15")]);
  assert.equal(p.cost, 0);
  assert.equal(p.keepCost, 0);
  assert.deepEqual(p.shares, { a: 0 });
});

test("案子跨過已付費的最後一天時，接著續訂", () => {
  const p = planService({ price: 100, paidUntil: toDay("2027-01-15") }, [job("a", "2027-01-10", "2027-01-20")]);
  assert.equal(p.runs[0].renews, true);
  assert.equal(fromDay(p.runs[0].start), "2027-01-16");
});

test("關掉再開沒有比較省時，建議一直留著", () => {
  const p = planService({ price: 650, paidUntil: toDay("2027-01-03") }, [job("a", "2027-01-09", "2027-02-16")]);
  assert.deepEqual(p.runs.map(r => dates(r.payments)), [["2027-01-04", "2027-02-04"]]);
  assert.equal(p.runs[0].renews, true);
  assert.equal(p.cost, p.keepCost);
});

test("下次扣款日過了會自動續到下一期，已取消就停在到期日", () => {
  const until = (next, canceled, today) => paidUntil(toDay(next), canceled, toDay(today));
  assert.equal(fromDay(until("2027-01-31", false, "2027-01-30")), "2027-01-30");
  assert.equal(fromDay(until("2027-01-31", false, "2027-03-01")), "2027-03-30");
  assert.equal(fromDay(until("2027-01-31", true, "2027-01-30")), "2027-01-30");
  assert.equal(until("2027-01-31", true, "2027-01-31"), undefined);
});

test("每週固定的工作只算還沒過的日子", () => {
  const days = expandJob({ id: "w", start: toDay("2027-01-01"), end: toDay("2027-01-20"), weekly: true }, toDay("2027-01-05"));
  assert.deepEqual(days.map(d => fromDay(d.start)), ["2027-01-08", "2027-01-15"]);
  assert.deepEqual(expandJob({ id: "x", start: 1, end: 4 }, 5), []);
});

test("沒有案子就不付錢", () => {
  const p = planService({ price: 100 }, []);
  assert.deepEqual([p.cost, p.keepCost, p.runs.length], [0, 0, 0]);
});

test("隨機案子：每天都有得用、不比一直留著貴、分攤加總等於費用", () => {
  let seed = 7;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 3000; i++) {
    const base = toDay("2027-01-01") + random(400);
    const jobs = Array.from({ length: 1 + random(6) }, (_, id) => { const start = base + random(300); return { id, start, end: start + random(50) }; });
    const paidUntil = random(3) ? undefined : base + random(60);
    const p = planService({ price: 1 + random(999), paidUntil }, jobs);
    for (const j of jobs) for (let d = j.start; d <= j.end; d++) assert.ok(d <= (paidUntil ?? -1) || p.runs.some(r => r.start <= d && d <= r.end));
    assert.ok(p.cost <= p.keepCost, JSON.stringify({ i, cost: p.cost, keep: p.keepCost }));
    assert.equal(Object.values(p.shares).reduce((a, b) => a + b, 0), p.cost);
  }
});

test("年約：不中途停、不算省下的錢，分攤只算有案子的月份", () => {
  const at = toDay, jobs = [{ id: "a", start: at("2027-04-01"), end: at("2027-04-10") }];
  const p = planService({ price: 100, paidUntil: at("2027-01-31"), keep: true }, jobs);
  assert.deepEqual([p.runs.length, p.runs[0].start, p.count, p.keepCount, p.cost, p.keepCost, p.shares.a], [1, at("2027-02-01"), 3, 3, 300, 300, 100]);
  assert.equal(planService({ price: 100, paidUntil: at("2027-01-31") }, jobs).count, 1);
});

test("行事曆是整天事件，特殊字元有跳脫", () => {
  const ics = buildIcs([{ day: toDay("2027-01-05"), title: "開通 A,B;C", detail: "第一行\n第二行" }], "20270101T000000Z");
  assert.match(ics, /DTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270106/);
  assert.match(ics, /SUMMARY:開通 A\\,B\\;C/);
  assert.match(ics, /DESCRIPTION:第一行\\n第二行/);
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});

test("沒查證取消規則時，等用完再取消，但要趕在扣款前", () => {
  assert.equal(cancelDay({ verified: true, start: 10, end: 39, lastUse: 20 }), 10);
  assert.equal(cancelDay({ verified: false, start: 10, end: 39, lastUse: 20 }), 21);
  assert.equal(cancelDay({ verified: false, start: 10, end: 39, lastUse: 39 }), 37);
  assert.equal(cancelDay({ verified: false, start: 10, end: 11, lastUse: 11 }), 10);
});

test("推薦：用最少的服務涵蓋用途，已經訂的優先", () => {
  const ids = (...args) => recommend(...args).map(p => p.service.id);
  assert.deepEqual(ids(["write", "image"]), ["chatgpt"]);
  assert.deepEqual(ids(["image"], ["midjourney"]), ["midjourney"]);
  assert.deepEqual(ids(["write", "image", "video"]), ["google"]);
  assert.deepEqual(ids(["image"], [], ["krea"]), ["krea"]);
  assert.equal(CATALOG.filter(s => s.rule).length, 21);
  assert.deepEqual(ids([]), []);
  for (const need of Object.keys(NEEDS)) assert.equal(recommend([need]).length, 1, need);
});

test("服務清單的資料完整", () => {
  assert.equal(new Set(CATALOG.map(s => s.id)).size, CATALOG.length);
  for (const s of CATALOG) assert.ok(s.does.every(n => NEEDS[n]) && (!s.rule || s.rule.startsWith("https://")), s.id);
});
