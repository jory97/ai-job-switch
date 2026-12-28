{
  const $ = id => document.getElementById(id);
  const esc = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const now = new Date();
  const TODAY = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
  const LIMIT = TODAY + 730; // 最多排兩年
  const STORE = "job-switch-2";
  const COLORS = ["#8a6100", "#3d6b7a", "#7d3f98", "#4d6b2f"];
  const KNOWN = Object.fromEntries(CATALOG.map(s => [s.id, s]));
  const money = n => `${n.toLocaleString("en-US")} 元`;
  // 十個月內不會認錯年份，就不顯示
  const full = day => { const [y, m, d] = fromDay(day).split("-"); return `${Math.abs(day - TODAY) < 300 ? "" : `${y}/`}${+m}/${+d}`; };
  const isDate = text => /^\d{4}-\d{2}-\d{2}$/.test(text);
  const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const colorOf = s => KNOWN[s.id]?.color ?? COLORS[Math.max(0, state.services.filter(x => !KNOWN[x.id]).indexOf(s)) % COLORS.length];

  // 有 logo 就用 logo，沒有就用名稱第一個字
  const logo = s => KNOWN[s.id]?.logo ? `<svg class="logo" viewBox="0 0 24 24" aria-hidden="true">${KNOWN[s.id].logo.map(d => `<path fill-rule="evenodd" d="${d}"/>`).join("")}</svg>` : `<span class="logo" aria-hidden="true">${esc([...s.name][0] ?? "?")}</span>`;
  const tag = s => `<span class="tag" style="--c:${colorOf(s)}">${logo(s)}</span>`;

  // 案子的封面圖：可以自己選，沒選就看名稱
  const ARTS = { poster: ["海報", null], brand: ["品牌", /品牌|識別|logo|名片/i], film: ["影片", /片|影|動畫|video/i], package: ["包裝", /包裝|禮盒|盒/], social: ["社群", /社群|貼文|圖文|ig|fb/i], slides: ["簡報", /簡報|提案|報告/], live: ["直播、聲音", /直播|podcast|配樂|配音|音樂|歌/i] };
  const artOf = job => ARTS[job.art] ? job.art : Object.keys(ARTS).find(k => ARTS[k][1]?.test(job.name)) ?? "poster";
  const art = id => `<svg class="art" aria-hidden="true"><use href="#art-${id}" width="100%" height="100%"/></svg>`;

  const service = (id, on, name = KNOWN[id].name) => ({ id, name, price: "", on, next: "", canceled: false });
  const blank = () => ({ v: 3, ready: false, services: [], jobs: [], log: [] });
  function example() {
    const at = n => fromDay(TODAY + n);
    const paid = (id, price, next) => ({ ...service(id, !!next), price, next: next ? at(next) : "" });
    return { ...blank(), ready: true, sample: true,
      services: [paid("chatgpt", "650", 10), paid("midjourney", "980", 19), paid("runway", "490"), paid("suno", "330")],
      jobs: [
        { id: "a", name: "咖啡店海報", start: at(2), end: at(9), weekly: false, uses: ["chatgpt", "midjourney"] },
        { id: "b", name: "品牌識別", start: at(38), end: at(58), weekly: false, uses: ["chatgpt", "midjourney"] },
        { id: "c", name: "形象短片", start: at(45), end: at(60), weekly: false, uses: ["runway", "suno"] },
        { id: "d", name: "禮盒包裝", start: at(94), end: at(108), weekly: false, uses: ["chatgpt", "midjourney"] },
      ] };
  }
  // 存檔和備份文字都從這裡讀，格式不對就回傳 null
  function parse(json) {
    try {
      const s = JSON.parse(json);
      const text = (o, keys) => keys.every(k => typeof o[k] === "string");
      if (typeof s.ready === "boolean" && s.services.every(x => text(x, ["id", "name", "price", "next"])) && s.jobs.every(x => text(x, ["id", "name", "start", "end"]) && isDate(x.start) && isDate(x.end) && Array.isArray(x.uses)) && s.log.every(x => text(x, ["title", "service"]) && Number.isInteger(x.day))) {
        // 離今天超過三年的案子不載入，不然日期太長會讓網頁卡死
        s.jobs = s.jobs.filter(x => [x.start, x.end].every(d => Math.abs(toDay(d) - TODAY) <= 1096));
        // 舊版預設放了三個服務，沒用到的就拿掉
        if (!s.v) Object.assign(s, { v: 3, services: s.services.filter(x => x.on || s.jobs.some(j => j.uses.includes(x.id))) });
        return s;
      }
    } catch {}
    return null;
  }
  function load() { try { return parse(localStorage.getItem(STORE)) ?? blank(); } catch { return blank(); } }
  let state = load(), steps = [], plans = [], editing = null, step = "start", ask = { needs: [], often: "project", prefer: [] }, undoTo = null, toastTimer, ticked = [];

  function problemOf(s) {
    if (s.price && !/^\d{1,6}$/.test(s.price)) return "月費請填整數，例如 650。";
    if (s.on && !isDate(s.next)) return "還缺下次扣款日。";
    if (s.on && Math.abs(toDay(s.next) - TODAY) > 730) return "扣款日太遠，請確認年份。";
    if (s.on && KNOWN[s.id]?.annual && !s.plan) return "請選月繳還是年約。";
    return "";
  }

  function calculate() {
    const jobs = state.jobs.map((job, order) => ({ ...job, order, days: expandJob({ ...job, start: toDay(job.start), end: toDay(job.end) }, TODAY) }));
    plans = state.services.map(s => {
      // 已取消而且到期，就是沒有訂閱了
      if (s.on && s.canceled && isDate(s.next) && toDay(s.next) <= TODAY) Object.assign(s, { on: false, canceled: false, next: "" });
      const problem = problemOf(s), mine = jobs.filter(job => job.uses.includes(s.id));
      const paid = s.on && !problem ? paidUntil(toDay(s.next), s.canceled, TODAY) : undefined;
      const days = mine.flatMap(job => job.days), keep = paid !== undefined && s.plan === "year" && !s.canceled; // 年約中途取消要付費，就一直留著
      return { s, problem, paid, days, mine, keep, ...planService({ price: problem ? 0 : +s.price, paidUntil: paid, keep }, problem ? [] : days) };
    });
    return jobs;
  }

  function makeSteps() {
    const list = [];
    for (const { s, problem, paid, runs, days, keep } of plans) {
      if (problem || keep) continue;
      const { rule, lead = 0, note = "", annual } = KNOWN[s.id] ?? {}, price = s.price ? ` ${money(+s.price)}` : "";
      const fee = `${price ? `付一次月費${price}` : "付一次月費"}`, lastUse = (from, to) => Math.max(...days.filter(d => d.start <= to && d.end >= from).map(d => Math.min(d.end, to)));
      const known = (lead ? `官方要求扣款前至少 ${lead} 天取消。` : rule ? "" : "還沒查證取消後能否用到期滿，所以等用完再取消。") + note;
      // 回傳 [哪天取消, 是否就在當期第一天]
      const when = (from, to) => { const use = lastUse(from, to), day = cancelDay({ verified: !!rule, start: from, end: to, lastUse: Number.isFinite(use) ? use : undefined }); return [day, day === from]; };
      const add = (day, kind, title, detail, once) => list.push({ day, kind, title, detail, once, rule, s });
      if (paid !== undefined && !s.canceled && !runs[0]?.renews) {
        const [day] = when(TODAY, paid), late = lead && paid + 1 - TODAY < lead ? `離扣款不到 ${lead} 天，可能還會扣一次，請先看官方說明。` : known;
        add(day, "cancel", `取消 ${s.name} 續訂`, `${rule ? `取消後仍可用到 ${full(paid)}。` : `${full(paid + 1)} 會扣款。`}${runs.length ? `下一個案子 ${full(runs[0].start)} 才開始。` : day > TODAY ? "" : "目前沒有案子會用到。"}${day > TODAY || lead ? late : note}`);
      }
      for (const run of runs) {
        const last = run.payments.at(-1), already = run.renews && !s.canceled, [day, same] = when(last, run.end), once = run.payments.length === 1 && same;
        const end = rule ? `可用到 ${full(run.end)}。` : `下次扣款是 ${full(run.end + 1)}。`;
        if (!already) add(run.start, "open", `開通 ${s.name}${once ? "，當天取消續訂" : ""}`, `${run.payments.length === 1 ? `${fee}，${end}${once ? known : note}` : `會連續用 ${run.payments.length} 個月，先不要取消。`}${annual ? "選可以隨時取消的月繳，不要選年約。" : ""}`, once);
        if (already || !once) add(day, "later", `${same ? `${s.name} 扣款後，取消續訂` : `取消 ${s.name} 續訂`}`, `${already ? "在這之前照常續訂就好。" : ""}${end}${known}`);
      }
    }
    return list.sort((a, b) => a.day - b.day);
  }

  function renderSummary() {
    const sum = key => plans.reduce((n, p) => n + p[key], 0), cost = sum("cost"), count = sum("count"), fewer = sum("keepCount") - count, saved = sum("keepCost") - cost;
    const priced = plans.every(p => p.s.price || !p.keepCount), busy = plans.some(p => p.days.length), stop = steps.filter(s => s.kind === "cancel" && s.day === TODAY);
    const cancel = stop.length > 1 ? `今天有 ${stop.length} 個可以取消` : stop.length ? `${stop[0].s.name} 今天可以取消` : "", keep = plans.some(p => p.keep);
    $("headline").textContent = !busy ? cancel || (keep ? "還沒有案子，年約先照常" : "還沒有案子，先不用訂閱")
      : plans.some(p => p.problem && p.days.length) ? "補上資料，才能排得準"
      : !count && !cancel && !keep ? "已經付過的就夠用，不用再付錢"
      : fewer ? (priced ? `接下來少付 ${money(saved)}` : `接下來少付 ${fewer} 次月費`)
      : cancel ? cancel
      : !count ? "年約照常，不用做什麼"
      : plans.some(p => p.count && p.paid !== undefined) ? "案子排得很滿，照常訂閱最划算" : `接下來付 ${count} 次月費${priced ? `，共 ${money(cost)}` : ""}`;
  }

  function pack(items) {
    const ends = [];
    for (const item of items.sort((a, b) => a.start - b.start)) {
      let lane = ends.findIndex(end => end < item.start);
      if (lane < 0) lane = ends.push(0) - 1;
      ends[lane] = item.end;
      item.lane = lane;
    }
    return Math.max(1, ends.length);
  }

  function renderChart() {
    const box = $("chart"), rows = plans.filter(p => p.s.on || p.mine.some(job => job.days.length));
    if (!rows.length) { box.innerHTML = `<p class="empty">加一個案子，這裡就會畫出哪天該開、哪天可以關。</p>`; return; }
    const first = TODAY - (new Date(TODAY * 86400000).getUTCDay() + 6) % 7; // 從本週一開始
    const days = Math.max(TODAY + 60, ...rows.flatMap(p => [p.paid ?? 0, ...p.runs.map(r => r.end)])) + 3 - first;
    const label = innerWidth > 760 ? 190 : 0;
    const width = Math.max(2.6, ((box.clientWidth || innerWidth) - 2 * parseFloat(getComputedStyle(box).paddingLeft) - label - 1) / days); // 盡量一眼看完，真的太長才捲動
    const place = (from, to) => `left:${(from - first) * width}px;width:${(to - from + 1) * width - 1}px`;
    const months = [first];
    for (let day = addMonths(toDay(fromDay(first).slice(0, 8) + "01"), 1); day < first + days; day = addMonths(day, 1)) months.push(day);
    const lines = months.slice(1).map(day => `<i style="left:${(day - first) * width}px"></i>`).join("");
    // 放得下才寫字，放不下就換短一點的，不要切一半
    const text = (size, ...options) => options.find(t => [...t].reduce((n, c) => n + (c > "\u2e80" ? 15 : 8.5), 18) <= size * width) ?? "";
    const row = p => {
      const items = p.mine.flatMap(job => job.days.map(d => ({ ...d, label: job.name, art: artOf(job) }))), lanes = pack(items), fewer = p.keepCount - p.count;
      const note = p.problem ? (p.s.on && p.paid === undefined && isDate(p.s.next) ? "資料還沒填完" : "還缺扣款日") : p.keep ? "年約，照常付" : fewer ? (p.s.price ? `少付 ${money(p.keepCost - p.cost)}` : `少付 ${fewer} 次`) : p.count ? (p.paid !== undefined ? "照常訂就好" : `付 ${p.count} 次`) : p.paid !== undefined ? `已付到 ${full(p.paid)}` : "";
      const bands = [...(p.paid !== undefined ? [{ from: TODAY, to: p.paid, text: "已付費" }] : []), ...p.runs.flatMap(r => r.payments.map((day, i) => ({ from: day, to: (r.payments[i + 1] ?? r.end + 1) - 1, text: `${full(day)} 付${p.s.price ? ` ${(+p.s.price).toLocaleString("en-US")}` : "款"}`, short: full(day) })))];
      if (p.keep) for (let day = bands.at(-1).to + 1; day < first + days; day = bands.at(-1).to + 1) bands.push({ from: day, to: Math.min(addMonths(day, 1), first + days) - 1, text: `${full(day)} 付款`, short: full(day) });
      const blanks = bands.map((b, i) => ({ from: (bands[i - 1]?.to ?? TODAY - 1) + 1, to: b.from - 1 })).filter(g => g.to >= g.from), pauses = blanks.filter(g => g.from > TODAY);
      // 每段空白剛好各省一次月費時才標金額，其他情況看左邊的總數
      const each = p.s.price && fewer && (pauses.length === 1 || pauses.length === fewer) ? (p.keepCost - p.cost) / pauses.length : 0;
      return `<div class="row" style="--c:${colorOf(p.s)}"><div class="name">${tag(p.s)}<div>${esc(p.s.name)}<small>${note}</small></div></div><div class="lane" style="height:${50 + lanes * 40}px">${lines}
        ${blanks.map(g => { const size = g.to - g.from + 1, save = each && g.from > TODAY ? text(size, `少付 ${money(each)}`, `省 ${each.toLocaleString("en-US")}`) : ""; return `<span class="gap" style="${place(g.from, g.to)}">${save ? `<b>${save}</b>` : ""}${text(size, g.from === TODAY ? "先不用開" : `停 ${size} 天`)}</span>`; }).join("")}
        ${bands.map(b => `<div class="band" style="${place(b.from, b.to)}">${text(b.to - b.from + 1, b.text, b.short ?? "")}</div>`).join("")}
        ${items.map(d => `<button type="button" class="chip${p.problem ? " loose" : ""}" data-act="edit" data-id="${esc(d.id)}" style="${place(d.start, d.end)};--l:${d.lane}" aria-label="${esc(d.label)}，${full(d.start)} 到 ${full(d.end)}" title="${esc(d.label)}">${(d.end - d.start + 1) * width > 34 ? art(d.art) : ""}${(d.end - d.start + 1) * width > 76 ? `<span>${esc(d.label)}</span>` : ""}</button>`).join("")}
      </div></div>`;
    };
    box.innerHTML = `<div class="sheet" style="width:${label + days * width}px"><div class="now" style="left:${label + (TODAY - first) * width}px"></div>
      <div class="row dates"><div class="name"></div><div class="lane">${lines}${months.map((day, i) => ((months[i + 1] ?? first + days) - day) * width > 34 ? `<b style="left:${(day - first) * width}px">${+fromDay(day).slice(5, 7)} 月</b>` : "").join("")}</div></div>
      ${rows.map(row).join("")}</div>`;
  }

  function renderJobs(jobs) {
    const fee = id => plans.reduce((n, p) => n + (p.shares[id] || 0), 0);
    $("jobs").innerHTML = jobs.length ? jobs.sort((a, b) => a.start < b.start ? -1 : 1).map(job => {
      const used = state.services.filter(s => job.uses.includes(s.id)), mine = plans.filter(p => job.uses.includes(p.s.id)), unsure = mine.some(p => p.problem), free = mine.some(p => !p.s.price && p.shares[job.id] === 0 && p.count);
      const when = job.weekly ? `${full(toDay(job.start))} 起每週，到 ${full(toDay(job.end))}` : `${full(toDay(job.start))} 到 ${full(toDay(job.end))}`;
      return `<button type="button" data-act="edit" data-id="${esc(job.id)}">${art(artOf(job))}<b>${esc(job.name)}</b><span class="soft">${when}</span><span class="dots">${used.map(s => `<span title="${esc(s.name)}">${tag(s)}<span class="sr">${esc(s.name)}</span></span>`).join("")}</span><span class="fee">${!job.days.length ? "已結束" : unsure ? "資料沒填完" : free ? "待填月費" : `工具費 ${money(fee(job.id))}`}</span></button>`;
    }).join("") : `<p class="empty">還沒有案子。</p>`;
  }

  function renderSteps() {
    const missing = plans.filter(p => p.problem && (p.s.on || p.mine.length)), due = steps.filter(s => s.day === TODAY);
    $("due").hidden = !due.length; $("due").textContent = due.length;
    $("missing").hidden = !missing.length;
    const left = plans.filter(p => p.problem && p.s.on).length;
    $("left").textContent = left ? `還有 ${left} 個沒填完，可以之後再補。` : "";
    $("today-title").textContent = due.length ? `今天做這 ${due.length} 件事就好` : ticked.length ? "今天的事都做完了" : "今天沒有要做的事";
    // 剛勾完的先留在原位，換頁才收起來，下一項才不會跑到滑鼠底下
    for (const t of ticked) due.splice(t.at, 0, t.step);
    const link = s => s.rule ? ` <a href="${s.rule}" target="_blank" rel="noopener">官方取消說明</a>` : "";
    // 今天要做的用大卡片，之後的用一行
    const card = s => { const open = s.kind === "open"; return `<article class="card${s.done ? " ticked" : ""}" style="--c:${colorOf(s.s)}"><div><h3><b>${esc(s.title)}</b></h3><p>${esc(s.detail)}${link(s)}</p>
      <label class="btn tick"><input type="checkbox" data-step="${steps.indexOf(s)}"${s.done ? " checked disabled" : ""} aria-label="完成：${esc(s.title)}">${s.done ? "完成了" : open ? "我開通好了" : "我取消好了"}</label></div>
      <div class="stage" aria-hidden="true"><svg class="wave" viewBox="0 0 400 74" preserveAspectRatio="none"><path d="M0 34c60-34 120 26 200 4s140-30 200 2v34H0z"/></svg><div class="ui"><span>${open ? "付費中" : "自動續訂"}<i${open === !!s.done ? ` class="on"` : ""}></i></span><small>${s.s.price ? `${money(+s.s.price)}／月` : "每月扣款"}</small></div><span class="orb">${logo(s.s)}</span></div></article>`; };
    const cards = list => list.length ? `<div class="cards">${list.map(card).join("")}</div>` : "";
    const item = s => `<div class="step">${tag(s.s)}<div><span class="soft">${full(s.day)}</span> <b>${esc(s.title)}</b><p>${esc(s.detail)}${link(s)}</p></div></div>`;
    const later = steps.filter(s => !due.includes(s)), log = state.log.slice(-8).reverse();
    const box = (title, body) => body ? `<div class="panel"><h2>${title}</h2>${body}</div>` : "";
    $("steps").innerHTML = box("先補資料", missing.map(p => `<p class="step">${tag(p.s)}<span><a href="#subs">補上 ${esc(p.s.name || "新服務")} 的資料</a>，才能算出安排。</span></p>`).join(""))
      + (cards(due) || box("今天", `<p class="soft">今天沒有要做的事。</p>`))
      + box("之後", later.map(item).join(""))
      + box("紀錄", log.map(l => `<p class="done">${full(l.day)}　${esc(l.title)}</p>`).join(""));
    $("soon").innerHTML = cards(due) + (later.length ? `<div class="panel later"><h2>之後</h2>${later.slice(0, 3).map(item).join("")}${later.length > 3 ? `<p class="done"><a href="#todo">看全部 ${due.length + later.length} 件</a></p>` : ""}</div>` : "");
    document.querySelector("[data-act=calendar]").hidden = !steps.length;
  }

  // 照目前安排，接下來五週哪天會扣款
  function renderCalendar() {
    const first = TODAY - (new Date(TODAY * 86400000).getUTCDay() + 6) % 7, last = first + 34, pays = [];
    for (const p of plans) {
      if (p.problem) continue;
      if (p.keep) for (let i = 0, day; (day = addMonths(p.paid + 1, i)) <= last; i++) pays.push({ day, s: p.s });
      else for (const day of p.runs.flatMap(r => r.payments)) if (day <= last) pays.push({ day, s: p.s });
    }
    const total = pays.reduce((n, p) => n + +p.s.price, 0);
    const cell = day => { const mine = pays.filter(p => p.day === day), [, m, d] = fromDay(day).split("-").map(Number); return `<div class="${day < TODAY ? "past" : day === TODAY ? "today" : ""}"><span>${d === 1 || day === first ? `${m}/${d}` : d}</span>${mine.map(p => `<i title="${esc(p.s.name)}${p.s.price ? ` ${money(+p.s.price)}` : ""}">${tag(p.s)}<span class="sr">${esc(p.s.name)} 扣款</span></i>`).join("")}</div>`; };
    $("calendar").innerHTML = `<h2>接下來五週的扣款</h2><p class="soft">${pays.length ? `照這樣排，會扣 ${pays.length} 次${pays.every(p => p.s.price) ? `，共 ${money(total)}` : ""}` : "照這樣排，不會扣款。"}</p>
      <div class="days">${[..."一二三四五六日"].map(t => `<b>${t}</b>`).join("")}${Array.from({ length: 35 }, (_, i) => cell(first + i)).join("")}</div>`;
  }

  function subNote({ s, problem, paid }) {
    if (problem) return `<span class="error">${problem}</span>`;
    const urgent = state.log.filter(l => l.service === s.id && l.urgent).length;
    const { annual } = KNOWN[s.id] ?? {};
    return [paid !== undefined ? `<label class="switch"><input type="checkbox" data-key="canceled"${s.canceled ? " checked" : ""}>${s.canceled ? `已取消續訂，可用到 ${full(paid)}` : "已經取消續訂"}</label>` : "", `<span>${KNOWN[s.id]?.rule ? `<a href="${KNOWN[s.id].rule}" target="_blank" rel="noopener">官方已寫明取消規則</a>` : annual && s.plan === "year" ? `年約不建議中途取消：超過 14 天要付剩餘合約金額的一半。<a href="${annual}" target="_blank" rel="noopener">官方說明</a>` : "取消規則還沒查證"}${KNOWN[s.id]?.note ? `，${KNOWN[s.id].note}` : ""}</span>`, urgent ? `<span>臨時需要過 ${urgent} 次</span>` : ""].join("");
  }
  function renderSubs() {
    const html = state.services.map(s => `<div class="sub${s.on ? " on" : ""}" data-id="${esc(s.id)}" style="--c:${colorOf(s)}">
      <span class="badge">${logo(s)}</span><b>${esc(s.name)}</b>
      <label class="switch"><input type="checkbox" data-key="on"${s.on ? " checked" : ""}>付費中</label>
      <label class="cost">月費（台幣）<input data-key="price" inputmode="numeric" placeholder="看帳單" value="${esc(s.price)}"></label>
      <label class="when">下次扣款日<input type="date" data-key="next" value="${esc(s.next)}"></label>
      <details class="more"><summary aria-label="${esc(s.name)} 更多選項">⋯</summary><button type="button" class="danger" data-act="remove-service">移除 ${esc(s.name)}</button></details>
      ${KNOWN[s.id]?.annual ? `<div class="plan" role="radiogroup" aria-label="付款方式">${[["month", "月繳，隨時可取消"], ["year", "年約"]].map(([value, text]) => `<label><input type="radio" name="plan-${esc(s.id)}" data-key="plan" value="${value}"${s.plan === value ? " checked" : ""}><span>${text}</span></label>`).join("")}</div>` : ""}
      <div class="note"></div></div>`).join("") || `<p class="empty">還沒有服務。</p>`;
    // 兩頁各有一份清單，單選的 name 要分開
    document.querySelectorAll(".subs").forEach((box, i) => { box.innerHTML = html.replaceAll('name="plan-', `name="plan${i}-`); });
  }

  const tiles = (list, act, lit) => `<div class="tiles">${list.map(s => `<button type="button" data-act="${act}" data-id="${esc(s.id)}" style="--c:${s.color}" aria-pressed="${lit(s)}">${logo(s)}<span>${esc(s.name)}</span></button>`).join("")}</div>`;
  const has = id => state.services.some(s => s.id === id);
  function renderWall() {
    const extra = state.services.filter(s => !KNOWN[s.id]).map(s => ({ ...s, color: colorOf(s) }));
    const groups = [...new Set(CATALOG.map(s => s.group))].map(g => [g, CATALOG.filter(s => s.group === g)]);
    if (extra.length) groups.push(["自己加的", extra]);
    const name = $("wall-search").value.trim(), query = name.toLowerCase();
    let group = document.querySelector("#wall-groups input:checked")?.value ?? "";
    if (!groups.some(([g]) => g === group)) group = "";
    if ($("wall-groups").childElementCount !== groups.length + 1) $("wall-groups").innerHTML = ["", ...groups.map(([g]) => g)].map(g => `<label><input type="radio" name="wall-group" value="${g}"${g === group ? " checked" : ""}><span>${g || "全部"}</span></label>`).join("");
    // 搜尋時不管分類，免得選錯分類就找不到
    const list = groups.flatMap(([g, all]) => query || !group || g === group ? all.filter(s => `${s.name} ${g}`.toLowerCase().includes(query)) : []);
    $("wall").innerHTML = tiles(list, "toggle", s => has(s.id)) + (list.length ? "" : `<p class="actions"><button type="button" class="primary" data-act="choose" data-name="${esc(name)}">加入「${esc(name)}」</button></p>`);
    $("picked").textContent = state.services.length ? `下一步：填扣款日（${state.services.length}）` : "都沒訂，下一步";
  }
  function renderFound() {
    const name = $("search").value.trim(), query = name.toLowerCase(), list = CATALOG.filter(s => !has(s.id) && `${s.name} ${s.group}`.toLowerCase().includes(query));
    const same = [...CATALOG, ...state.services].some(s => s.name.toLowerCase() === query);
    $("found").innerHTML = (list.length ? tiles(list, "choose", () => false) : "") + (name && !same ? `<p class="actions"><button type="button" class="primary" data-act="choose">加入「${esc(name)}」</button></p>` : "") + (!list.length && same ? `<p class="soft">已經加過了。</p>` : "");
  }

  const OFTEN = { some: ["偶爾用一下", "先看免費版夠不夠，不夠再開一個月。"], project: ["有案子才用", "有案子那個月開，做完就停。"], weekly: ["每週都用", "每個月都會用到，可以一直訂。"] };
  function renderAsk() {
    const chip = (type, group, value, text, on) => `<label><input type="${type}" name="${group}" value="${value}"${on ? " checked" : ""}><span>${text}</span></label>`;
    $("needs").innerHTML = Object.entries(NEEDS).map(([id, text]) => chip("checkbox", "need", id, text, ask.needs.includes(id))).join("");
    $("often").innerHTML = Object.entries(OFTEN).map(([id, [text]]) => chip("radio", "often", id, text, ask.often === id)).join("");
    renderAdvice();
  }
  const COMBOS = [["做社群圖文", ["write", "image", "edit"]], ["剪短影音", ["cut", "voice", "music"]], ["做影片和配樂", ["image", "video", "music"]], ["做簡報提案", ["research", "write", "slides"]]];
  function renderAdvice() {
    const have = state.services.filter(s => s.on).map(s => s.id);
    if (!ask.needs.length) {
      $("advice").innerHTML = `<h2>或從常見的工作開始</h2><div class="combos">${COMBOS.map(([name, needs], i) => `<button type="button" data-act="combo" data-id="${i}">${art(["social", "film", "live", "slides"][i])}<b>${name}</b><span class="soft">${needs.map(n => NEEDS[n]).join("、")}</span><span class="dots">${recommend(needs, have).map(p => tag(p.service)).join("")}</span></button>`).join("")}</div>`;
      return;
    }
    const picks = recommend(ask.needs, have, ask.prefer), ids = picks.map(p => p.service.id);
    const fresh = picks.filter(p => !have.includes(p.service.id));
    const others = CATALOG.filter(s => !ids.includes(s.id) && s.does.some(n => ask.needs.includes(n)));
    $("advice").innerHTML = `<h2>${fresh.length ? `${fresh.length < picks.length ? "再加" : "訂"} ${fresh.length} 個就夠` : "不用再訂，已經夠用"}</h2>
      <div class="picks">${picks.map(({ service: s, covers }) => `<div class="pick" style="--c:${s.color}">${logo(s)}<div><b>${esc(s.name)}</b><p>${covers.map(n => NEEDS[n]).join("、")}</p></div><span>${have.includes(s.id) ? "已經訂了" : ask.prefer.includes(s.id) ? "你指定的" : ""}</span></div>`).join("")}</div>
      <p class="how">${OFTEN[ask.often][1]}</p>
      <p class="actions"><button type="button" class="primary" data-act="adopt">用這個組合安排案子</button>${ask.prefer.length ? `<button type="button" data-act="unprefer">回到原本推薦</button>` : ""}</p>
      ${others.length ? `<h2>想用別的？點一下改用</h2>${tiles(others, "prefer", () => false)}` : ""}
      <p class="fine">推薦只看「訂幾個就夠」，沒有評比品質，也沒有收廣告費。各方案的功能、額度和商用授權不同，付款前請看官方說明。</p>`;
  }

  function refresh() {
    const jobs = calculate();
    steps = makeSteps();
    renderSummary(); renderChart(); renderJobs(jobs); renderSteps(); renderCalendar();
    for (const row of document.querySelectorAll(".sub")) {
      const plan = plans.find(p => p.s.id === row.dataset.id);
      row.classList.toggle("on", plan.s.on);
      // 正在操作的開關不重畫，才不會失去焦點
      if (!row.querySelector(".note").contains(document.activeElement)) row.querySelector(".note").innerHTML = subNote(plan);
    }
    $("orbs").innerHTML = state.services.slice(0, 4).map((s, i) => `<span class="orb" style="--c:${colorOf(s)};${["--s:96px;--k:26;left:3%;top:40px", "--s:100px;--k:-28;right:2%;top:32px", "--s:74px;--k:-18;left:11%;top:158px", "--s:78px;--k:20;right:10%;top:154px"][i]}">${logo(s)}</span>`).join("");
    $("sample").hidden = !state.sample;
    if (!state.sample) try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { $("nosave").hidden = false; }
  }
  const redraw = () => { renderSubs(); renderWall(); renderAdvice(); refresh(); };

  function toast(text, undo, act) {
    clearTimeout(toastTimer);
    undoTo = undo ?? null;
    $("toast").innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button" data-act="undo">復原</button>` : act ?? ""}`;
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 8000);
  }
  // 會改到資料的動作都走這裡，所以都能復原
  function change(text, edit) {
    const before = { state: JSON.stringify(state), ticked: [...ticked] };
    edit(); redraw(); toast(text, before);
  }

  function show() {
    const wanted = location.hash.replace(/^#\/?/, "");
    const view = wanted === "ask" ? "ask" : !state.ready ? step : ["timeline", "todo", "subs"].includes(wanted) ? wanted : "timeline";
    document.body.dataset.view = view;
    document.body.classList.toggle("setup", !state.ready);
    for (const section of document.querySelectorAll("main > [data-view]")) section.hidden = section.dataset.view !== view;
    for (const link of document.querySelectorAll("nav a")) link.hash === `#${view}` ? link.setAttribute("aria-current", "page") : link.removeAttribute("aria-current");
    $("toast").hidden = true;
    if (ticked.length) { ticked = []; renderSteps(); }
    if (view === "timeline") renderChart();
    scrollTo(0, 0);
  }
  const go = view => { location.hash = `#${view}`; show(); };

  const useChip = (s, on) => `<label style="--c:${colorOf(s)}"><input type="checkbox" name="uses" value="${esc(s.id)}"${on ? " checked" : ""}><span>${tag(s)}${esc(s.name)}</span></label>`;
  function openJob(id, preset) {
    const form = $("job-form"), job = state.jobs.find(j => j.id === id);
    editing = job?.id ?? null;
    form.reset();
    $("job-title").textContent = job ? "編輯案子" : "加案子";
    $("remove-job").hidden = !job;
    $("job-error").textContent = "";
    const uses = job?.uses ?? preset?.uses ?? state.services.filter(s => s.on).map(s => s.id).slice(0, 1);
    $("uses").innerHTML = state.services.map(s => useChip(s, uses.includes(s.id))).join("");
    $("arts").innerHTML = Object.entries(ARTS).map(([key, [name]]) => `<label title="${name}"><input type="radio" name="art" value="${key}" aria-label="${name}"${job?.art === key ? " checked" : ""}><span>${art(key)}</span></label>`).join("");
    if (preset?.weekly) form.elements.weekly.value = "1";
    if (job) { for (const key of ["name", "start", "end"]) form.elements[key].value = job[key]; form.elements.weekly.value = job.weekly ? "1" : ""; }
    labelDates();
    $("job-dialog").showModal();
  }
  function labelDates() {
    const weekly = $("job-form").elements.weekly.value;
    $("start-label").textContent = weekly ? "第一次" : "開始";
    $("end-label").textContent = weekly ? "做到哪天" : "結束";
  }
  function saveJob(event) {
    event.preventDefault();
    const form = $("job-form"), data = new FormData(form);
    const job = { id: editing ?? newId(), name: data.get("name").trim() || "未命名案子", start: data.get("start"), end: data.get("end"), weekly: data.get("weekly") === "1", uses: data.getAll("uses"), art: data.get("art") ?? "" };
    const error = !isDate(job.start) || !isDate(job.end) ? "請選兩個日期。"
      : job.end < job.start ? "後面的日期不能早於前面的日期。"
      : toDay(job.end) > LIMIT || toDay(job.start) < TODAY - 730 ? "只能排前後兩年內的案子，請確認年份。"
      : !job.uses.length ? "請至少選一個會用到的服務。" : "";
    $("job-error").textContent = error;
    if (error) return;
    $("job-dialog").close();
    change(editing ? `已更新「${job.name}」` : `已加入「${job.name}」`, () => {
      const at = state.jobs.findIndex(j => j.id === job.id);
      at < 0 ? state.jobs.push(job) : state.jobs.splice(at, 1, job);
    });
  }

  function openUrgent() {
    $("urgent").innerHTML = plans.filter(p => p.s.name && !p.problem).map(({ s, paid }) => `<div class="case"><b>${tag(s)}${esc(s.name)}</b>${paid !== undefined
      ? `<p class="soft">現在就能用，可用到 ${full(paid)}。</p>`
      : `<p class="soft">先看免費版夠不夠。不夠再開一個月${s.price ? ` ${money(+s.price)}` : ""}，可用到 ${full(addMonths(TODAY, 1) - 1)}。</p><p class="actions"><button type="button" data-act="free" data-id="${esc(s.id)}">免費版夠用</button><button type="button" data-act="bought" data-id="${esc(s.id)}">我開通了</button></p>`}</div>`).join("") || `<p class="empty">先到「訂閱」加入服務。</p>`;
    $("urgent-dialog").showModal();
  }

  const log = (s, title, urgent = false) => state.log.push({ day: TODAY, service: s.id, title, urgent });
  const open = (s, once) => Object.assign(s, { on: true, next: fromDay(addMonths(TODAY, 1)), canceled: once, plan: "month" }); // 待辦已經提醒要選月繳
  const CHANGES = ["add", "edit", "pick", "remove-service", "adopt", "remove-job", "free", "bought", "restore"];
  async function copy(field) {
    try { await navigator.clipboard.writeText(field.value); return true; } catch { field.focus(); field.select(); return document.execCommand("copy"); }
  }
  const actions = {
    toggle(el) {
      const { id } = el.dataset;
      has(id) ? state.services = state.services.filter(s => s.id !== id) : state.services.push(service(id, true));
      redraw(); document.querySelector(`#wall [data-id="${CSS.escape(id)}"]`)?.focus();
    },
    fill() { step = "fill"; state.services.length ? go("fill") : actions.ready(); },
    back() { step = "start"; go("start"); },
    ask() { go("ask"); },
    pick() { $("search").value = ""; renderFound(); $("pick-dialog").showModal(); $("search").focus(); },
    // 從「加案子」打開時，只是案子會用到，不代表已經在付費
    choose(el) {
      const forJob = $("job-dialog").open, s = el.dataset.id ? service(el.dataset.id, !forJob) : service(newId(), !forJob, el.dataset.name ?? $("search").value.trim());
      state.services.push(s);
      $("pick-dialog").close();
      $("wall-search").value = "";
      redraw();
      if (forJob) $("uses").insertAdjacentHTML("beforeend", useChip(s, true));
      else if (state.ready) document.querySelector(`main > [data-view=subs] .sub:last-child [data-key=price]`).focus();
    },
    combo(el) { ask.needs = [...COMBOS[el.dataset.id][1]]; ask.prefer = []; renderAsk(); document.querySelector("#needs input:checked").focus(); },
    prefer(el) { const s = KNOWN[el.dataset.id]; ask.prefer = [...ask.prefer.filter(id => !KNOWN[id].does.some(n => s.does.includes(n) && ask.needs.includes(n))), s.id]; renderAdvice(); },
    unprefer() { ask.prefer = []; renderAdvice(); },
    adopt() {
      const uses = recommend(ask.needs, state.services.filter(s => s.on).map(s => s.id), ask.prefer).map(p => p.service.id);
      for (const id of uses) if (!has(id)) state.services.push(service(id, false));
      state.ready = true; redraw(); go("timeline"); openJob(null, { uses, weekly: ask.often === "weekly" });
    },
    own() { step = "start"; state = load(); $("toast").hidden = true; redraw(); show(); },
    sample() { state = example(); redraw(); go("timeline"); },
    ready() { state.ready = true; refresh(); go("timeline"); openJob(); },
    add: () => openJob(),
    edit: el => openJob(el.dataset.id),
    urgent: openUrgent,
    close: el => el.closest("dialog").close(),
    undo() { state = JSON.parse(undoTo.state); ticked = undoTo.ticked; $("toast").hidden = true; redraw(); if (document.body.classList.contains("setup") === state.ready) show(); },
    "remove-job"() {
      const job = state.jobs.find(j => j.id === editing);
      $("job-dialog").close();
      change(`已刪除「${job.name}」`, () => { state.jobs = state.jobs.filter(j => j !== job); });
    },
    "remove-service"(el) {
      const { id } = el.closest(".sub").dataset, only = state.jobs.filter(j => j.uses.length === 1 && j.uses[0] === id);
      if (only.length) return toast(`「${only[0].name}」只用這個服務，請先改案子。`);
      change("已移除服務", () => {
        state.services = state.services.filter(s => s.id !== id);
        for (const job of state.jobs) job.uses = job.uses.filter(u => u !== id);
      });
    },
    free(el) { const s = state.services.find(x => x.id === el.dataset.id); $("urgent-dialog").close(); change("已記下，這次沒花錢", () => log(s, `臨時要用 ${s.name}，免費版夠用`, true)); },
    bought(el) { const s = state.services.find(x => x.id === el.dataset.id); $("urgent-dialog").close(); change(`已記下，記得取消 ${s.name} 續訂`, () => { open(s, false); log(s, `臨時開通 ${s.name}`, true); }); },
    calendar() {
      const day = n => fromDay(n).replaceAll("-", "");
      $("events").innerHTML = steps.map(s => `<p class="case"><span class="soft">${full(s.day)}</span> ${esc(s.title)}<br><a href="https://calendar.google.com/calendar/render?${esc(new URLSearchParams({ action: "TEMPLATE", text: s.title, dates: `${day(s.day)}/${day(s.day + 1)}`, details: s.detail }))}" target="_blank" rel="noopener">加到 Google 日曆</a></p>`).join("");
      $("events-text").value = steps.map(s => `${full(s.day)} ${s.title}`).join("\n");
      // 放在別人的頁面框裡時瀏覽器不准下載，就不顯示
      document.querySelector("[data-act=ics]").hidden = window !== top;
      $("calendar-dialog").showModal();
    },
    backup() { $("backup-text").value = state.sample ? "" : JSON.stringify(state); $("backup-error").textContent = ""; $("backup-dialog").showModal(); },
    restore() {
      const next = parse($("backup-text").value);
      if (!next) { $("backup-error").textContent = "這段文字不完整，請重新複製整段。"; return; }
      $("backup-dialog").close();
      change("已還原", () => { state = next; });
      const undo = undoTo; show(); toast("已還原", undo);
    },
    close(el) { el.closest("dialog").close(); },
    feedback() { $("feedback-dialog").showModal(); },
    async copy(el) { el.textContent = await copy($(el.dataset.from)) ? "已複製" : "請手動選取複製"; setTimeout(() => { el.textContent = el.dataset.from === "events-text" ? "複製清單" : "複製"; }, 2000); },
    async "copy-feedback"(el) {
      const box = Object.assign(document.createElement("textarea"), { value: [...document.querySelectorAll("#feedback-dialog label")].map(l => `${l.firstChild.data}\n${l.lastElementChild.value || "（沒填）"}`).join("\n\n") });
      $("feedback-dialog").append(box); el.textContent = await copy(box) ? "已複製" : "請手動選取複製"; box.remove();
      setTimeout(() => { el.textContent = "複製"; }, 2000);
    },
    ics() {
      const url = URL.createObjectURL(new Blob([buildIcs(steps, new Date().toISOString().replace(/[-:]|\.\d+/g, ""))], { type: "text/calendar" }));
      Object.assign(document.createElement("a"), { href: url, download: "案子開關.ics" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
  const blocked = () => toast("這是範例，不能修改。", null, `<button type="button" data-act="own">開始填我的</button>`);

  document.addEventListener("click", event => {
    const el = event.target.closest("[data-act]");
    for (const menu of document.querySelectorAll("details[open]")) if (!menu.contains(event.target)) menu.open = false;
    if (!el) return;
    if (state.sample && CHANGES.includes(el.dataset.act)) { document.querySelector("dialog[open]")?.close(); return blocked(); }
    actions[el.dataset.act](el);
  });
  document.addEventListener("input", event => {
    const el = event.target, row = el.closest(".sub");
    if (el.id === "search") return renderFound();
    if (el.id === "wall-search" || el.name === "wall-group") { if (el.name === "wall-group") $("wall-search").value = ""; return renderWall(); }
    if (el.name === "need") { ask.needs = Object.keys(NEEDS).filter(n => document.querySelector(`#needs [value=${n}]`).checked); ask.prefer = ask.prefer.filter(id => KNOWN[id].does.some(n => ask.needs.includes(n))); return renderAdvice(); }
    if (el.name === "often") { ask.often = el.value; return renderAdvice(); }
    if (el.name === "weekly") return labelDates();
    if (el.dataset.step) {
      if (state.sample) { el.checked = false; return blocked(); }
      const { s, kind, once, title } = steps[el.dataset.step], at = [...el.closest("#steps, #soon").querySelectorAll(".tick input")].indexOf(el);
      return change(`完成：${title}`, () => { ticked = [...ticked, { at, step: { ...steps[el.dataset.step], done: true } }].sort((a, b) => a.at - b.at); kind === "open" ? open(s, once) : s.canceled = true; log(s, title); });
    }
    if (!row) return;
    if (state.sample) { redraw(); return blocked(); }
    const s = state.services.find(x => x.id === row.dataset.id), { key } = el.dataset;
    s[key] = el.type === "checkbox" ? el.checked : el.value.trim();
    if (key === "on" && !s.on) Object.assign(s, { next: "", canceled: false, plan: "" }), row.querySelector("[data-key=next]").value = "", row.querySelectorAll("[data-key=plan]").forEach(x => { x.checked = false; });
    refresh();
  });
  $("job-form").addEventListener("submit", saveJob);
  addEventListener("hashchange", show);
  let width = innerWidth;
  addEventListener("resize", () => { if (width !== innerWidth) { width = innerWidth; renderChart(); } });

  // 上方的圓形 logo 跟著滑鼠輕輕移動。觸控裝置和「減少動態效果」不啟用
  if (matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) addEventListener("pointermove", event => {
    $("orbs").style.setProperty("--mx", (event.clientX / innerWidth - .5).toFixed(3));
    $("orbs").style.setProperty("--my", (event.clientY / innerHeight - .5).toFixed(3));
  });

  renderAsk();
  redraw();
  show();
}
