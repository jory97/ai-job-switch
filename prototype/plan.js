// 排程與費用計算。日期一律用「天數」整數，避免時區誤差。
const DAY_MS = 86400000;
const toDay = text => Date.parse(`${text}T00:00:00Z`) / DAY_MS;
const fromDay = day => new Date(day * DAY_MS).toISOString().slice(0, 10);

// 月費在每月同一天續訂；該月沒有那天就用月底（1/31 之後是 2/28）
function addMonths(day, count) {
  const d = new Date(day * DAY_MS), year = d.getUTCFullYear(), month = d.getUTCMonth() + count;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(d.getUTCDate(), last)) / DAY_MS;
}

// 目前這一期能用到哪天。沒取消就會每月自動續訂；扣款日當天視為已付款
function paidUntil(nextCharge, canceled, today) {
  let next = nextCharge;
  for (let i = 1; next <= today; i++) {
    if (canceled) return undefined;
    next = addMonths(nextCharge, i);
  }
  return next - 1;
}

// 哪天取消最安全。查證過「取消後仍可用到期滿」就當期第一天取消；沒查證就等最後一次使用後，但最晚在扣款前 3 天
function cancelDay({ verified, start, end, lastUse }) {
  return verified ? start : Math.max(start, Math.min((lastUse ?? start - 1) + 1, end - 2));
}

// 每週固定的工作拆成一天一筆，已經過去的日子不算
function expandJob({ id, start, end, weekly }, today) {
  if (!weekly) return end < today ? [] : [{ id, start: Math.max(start, today), end }];
  const days = [];
  for (let day = start; day <= end; day += 7) if (day >= today) days.push({ id, start: day, end: day });
  return days;
}

// 把一次月費依使用天數分給各案子，四捨五入後的零頭給餘數最大的案子
function splitPayment(price, from, to, jobs, shares) {
  const used = jobs.map(job => ({ id: job.id, days: Math.min(job.end, to) - Math.max(job.start, from) + 1 })).filter(u => u.days > 0);
  const total = used.reduce((sum, u) => sum + u.days, 0);
  for (const u of used) { u.exact = price * u.days / total; u.share = Math.floor(u.exact); }
  let left = price - used.reduce((sum, u) => sum + u.share, 0);
  for (const u of [...used].sort((a, b) => (b.exact - b.share) - (a.exact - a.share))) if (left-- > 0) u.share++;
  for (const u of used) shares[u.id] += u.share;
}

/**
 * 找出付費次數最少的排法：從最早還沒涵蓋的使用日開通，一路涵蓋到當期結束。
 * price 為整數月費；paidUntil 是目前已付費、還能用到的最後一天（可省略）；keep 表示不能中途停（年約）。
 */
function planService({ price, paidUntil, keep }, jobs) {
  const sorted = [...jobs].sort((a, b) => a.start - b.start);
  const shares = Object.fromEntries(jobs.map(job => [job.id, 0]));
  const runs = [];
  let covered = paidUntil ?? -Infinity;

  for (const job of sorted) {
    let day = Math.max(job.start, covered + 1);
    while (day <= job.end) {
      let run = runs.at(-1);
      if (!run || day > run.end + 1) {
        run = { start: day, payments: [], renews: day === covered + 1 && !runs.length };
        runs.push(run);
      }
      run.payments.push(day);
      run.end = covered = addMonths(run.start, run.payments.length) - 1;
      splitPayment(price, day, run.end, jobs, shares);
      day = covered + 1;
    }
  }

  // 對照組：從同一天開始一直留著，直到最後一個案子結束
  const lastDay = Math.max(...jobs.map(job => job.end));
  const keepStart = paidUntil === undefined ? runs[0]?.start : paidUntil + 1;
  let keepCount = 0;
  if (jobs.length) while (addMonths(keepStart, keepCount) <= lastDay) keepCount++;

  // 中途關掉也沒有比較省，就一直留著，不用多做一次取消和重開
  const gaps = runs.length > 1 || (paidUntil !== undefined && runs.length && !runs[0].renews);
  if (gaps && (keep || runs.reduce((sum, run) => sum + run.payments.length, 0) === keepCount)) {
    const payments = Array.from({ length: keepCount }, (_, i) => addMonths(keepStart, i));
    runs.splice(0, runs.length, { start: keepStart, payments, end: addMonths(keepStart, keepCount) - 1, renews: paidUntil !== undefined });
    if (keep) {
      for (const id in shares) shares[id] = 0;
      for (const day of payments) splitPayment(price, day, addMonths(day, 1) - 1, jobs, shares);
    }
  }
  const count = runs.reduce((sum, run) => sum + run.payments.length, 0);
  return { runs, shares, count, keepCount, cost: count * price, keepCost: keepCount * price };
}

function buildIcs(events, stamp) {
  const clean = text => text.replace(/[\\,;]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const compact = day => fromDay(day).replaceAll("-", "");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ai-setup-advisor//prototype//ZH",
    ...events.flatMap((event, i) => ["BEGIN:VEVENT", `UID:${stamp}-${i}@ai-setup-advisor`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(event.day)}`, `DTEND;VALUE=DATE:${compact(event.day + 1)}`,
      `SUMMARY:${clean(event.title)}`, `DESCRIPTION:${clean(event.detail)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${clean(event.title)}`, "TRIGGER:PT9H", "END:VALARM", "END:VEVENT"]),
    "END:VCALENDAR", ""].join("\r\n");
}

if (typeof module !== "undefined") module.exports = { toDay, fromDay, addMonths, paidUntil, expandJob, cancelDay, planService, buildIcs };
