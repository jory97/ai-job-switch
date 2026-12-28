# 用真的瀏覽器走兩套流程：A 看範例、填訂閱和案子；B 用「幫我選」開始、備份還原。
# 先跑 node prototype/build.js，再跑 python tests/browser.py
import os, subprocess, sys, datetime as D
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent; S=ROOT/"tests"/"shots"; U=(ROOT/"_site"/"index.html").as_uri()
if len(sys.argv)==1:
    S.mkdir(exist_ok=True)
    runs=[subprocess.Popen([sys.executable,__file__,str(w),str(h),who]) for who in "AB" for w,h in((1440,900),(768,1024),(390,844))]
    sys.exit(any([r.wait() for r in runs]))
w,h,who=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
# 固定日期，測試結果才不會每天不同
T=D.date(2026,12,28); d=lambda n:(T+D.timedelta(n)).isoformat(); bad=[]
def eq(n,g,x):
    if g!=x: bad.append((n,g,x))
with sync_playwright() as p:
    b=p.chromium.launch(channel=os.environ.get("BROWSER_CHANNEL","msedge")); errs=[]
    c=b.new_context(viewport={"width":w,"height":h},locale="zh-TW",timezone_id="Asia/Taipei",accept_downloads=True).new_page(); c.set_default_timeout(4000)
    c.clock.set_fixed_time(D.datetime(2026,12,28,10,tzinfo=D.timezone(D.timedelta(hours=8)))); c.on("console",lambda m:"Content Security Policy" in m.text and errs.append(m.text[:200])); c.on("pageerror",lambda e:errs.append(str(e))); c.goto(U); c.wait_for_timeout(500)
    def snap(n): c.wait_for_timeout(120); eq("overflow "+n,c.evaluate("document.documentElement.scrollWidth-innerWidth"),0); c.screenshot(path=f"{S}/v_{n}{w}.png")
    def fits():
        eq("fields apart",c.evaluate("[...document.querySelectorAll('.sub')].filter(r=>r.offsetParent).every(r=>{const a=r.querySelector('[data-key=price]').getBoundingClientRect(),b=r.querySelector('[data-key=next]').getBoundingClientRect();return a.right<b.left||a.bottom<b.top})"),True)
    chart=lambda:eq("chart fits",c.evaluate("(e=>e.scrollWidth-e.clientWidth)(document.getElementById('chart'))<=1"),True)
    go=lambda v:c.click(f'nav a[href="#{v}"]'); head=lambda:c.locator("#headline").text_content(); act=lambda a:c.locator(f'[data-act="{a}"]:visible').first.click(); vis=lambda q:c.locator(q+":visible")
    tile=lambda i:c.locator(f'#wall [data-id="{i}"]').click()
    steps=lambda:c.locator("#steps b").all_text_contents()
    def job(name,a,z,uses,weekly=False):
        if not c.locator("#job-dialog").evaluate("e=>e.open"): act("add")
        c.fill("#job-form [name=name]",name)
        if weekly: c.check("#job-form [name=weekly][value='1']",force=True)
        c.fill("#job-form [name=start]",a); c.fill("#job-form [name=end]",z)
        for i in c.locator("#uses input").all():
            if i.is_checked()!=(i.get_attribute("value") in uses): i.click(force=True)
        c.click("#job-form [type=submit]")
    try:
        if who=="A":
            act("sample")
            if w>1000:
                pos=lambda:c.evaluate("getComputedStyle(document.querySelector('#orbs .orb')).translate"); c.mouse.move(100,100); c.wait_for_timeout(600); a=pos(); c.mouse.move(1300,800); c.wait_for_timeout(600); eq("orbs move",a!=pos(),True)
            snap("sample")
            if w>1000:
                c.mouse.move(60,700); c.wait_for_timeout(2500); eq("nav still works",c.locator("nav a:visible").count(),4)
            chart(); eq("sample amount",head(),"接下來少付 2,280 元"); c.locator(".chip").first.click(); eq("blocked",c.locator("#job-dialog").evaluate("e=>e.open"),False)
            go("todo"); eq("days",c.locator(".days > div").count(),35); eq("charges",c.locator(".days .tag").count(),0); snap("todo"); c.locator("#sample button").click(); eq("start",c.evaluate("document.body.dataset.view"),"start")
            c.fill("#wall-search","不存在"); c.click("#wall .primary"); eq("custom added",c.locator("#wall [aria-pressed=true]").count(),1); c.locator("#wall [aria-pressed=true]").click()
            c.fill("#wall-search","runw"); eq("tabs apart",c.evaluate("[...document.querySelectorAll('#wall-groups span')].every(e=>e.scrollWidth<=e.clientWidth+1)"),True); eq("wall search",c.locator("#wall button").count(),1); c.locator("#wall-groups label").nth(3).click(); eq("wall group",c.locator("#wall button").count(),6); c.locator("#wall-groups label").first.click(); eq("wall all",c.locator("#wall button").count(),27)
            for i in("chatgpt","midjourney","adobe","suno"): tile(i)
            tile("suno"); eq("count",c.inner_text("#picked"),"下一步：填扣款日（3）"); c.evaluate("scrollTo(0,0)"); snap("start")
            act("fill"); eq("three",vis(".sub").count(),3); vis("[data-id=chatgpt] [data-key=next]").fill(d(19)); vis("[data-id=midjourney] [data-key=next]").fill(d(7)); vis("[data-id=chatgpt] [data-key=price]").fill("650"); snap("fill"); fits()
            eq("left",c.inner_text("#left"),"還有 1 個沒填完，可以之後再補。"); act("ready"); c.click("#job-form [type=submit]"); eq("err",c.inner_text("#job-error"),"請選兩個日期。")
            job("<b>菜單</b>",d(0),d(3),["chatgpt","midjourney"]); eq("escaped",c.locator(".chip b").count(),0)
            eq("rail",c.locator("nav a:visible").count(),4); eq("title agrees",head(),"今天有 2 個可以取消"); eq("safe cancel",[s for s in steps() if "Midjourney" in s],["取消 Midjourney 續訂"])
            eq("adobe missing",c.locator("#missing").is_visible(),True); go("subs"); vis("[data-id=adobe] [data-key=next]").fill(d(12)); eq("asks plan",c.locator("#missing").is_visible(),True); plan=lambda v:vis(f".sub[data-id=adobe] .plan label:has([value={v}])").click()
            plan("year"); eq("fixed",c.locator("#missing").is_visible(),False); eq("year keeps",[s for s in steps() if "Adobe" in s],[]); plan("month"); eq("month cancels",len([s for s in steps() if "Adobe" in s]),1); snap("subs"); fits()
            go("timeline"); job("品牌識別",d(60),d(70),["chatgpt"]); eq("times","少付" in head(),True)
            act("add"); c.locator("#job-dialog [data-act=pick]").click(); c.fill("#search","ru"); eq("search",c.locator("#found .tiles button").count(),1); c.locator("#found [data-id=runway]").click(); eq("checked",c.locator("#uses [value=runway]").is_checked(),True); snap("dialog")
            job("短片",d(10),d(14),["runway"]); eq("runway not paid",[s for s in steps() if "Runway" in s],["開通 Runway，當天取消續訂"])
            go("subs"); plan("year"); vis("[data-id=adobe] [data-key=price]").fill("1780"); go("todo"); eq("cal",c.locator(".days i").evaluate_all("e=>e.map(x=>x.title)"),["Runway","Adobe 1,780 元"]); c.locator("#calendar").scroll_into_view_if_needed(); snap("cal"); go("timeline"); snap("year")
            c.locator("#jobs button").first.click(); act("remove-job"); eq("deleted",c.locator("#jobs button").count(),2); act("undo"); eq("undo",c.locator("#jobs button").count(),3)
            c.reload(); eq("persist",c.locator("#jobs button").count(),3); snap("mine")
        else:
            act("ask"); act("back"); eq("back",c.evaluate("document.body.dataset.view"),"start"); act("ask"); snap("ask0"); c.locator(".combos button").nth(2).click(); eq("combo",c.locator(".pick").count()>0,True); [e.click(force=True) for e in c.locator("#needs input:checked").all()[::-1]]; eq("combos back",c.locator(".combos button").count(),4); c.locator("#needs input[value=image]").click(force=True); c.locator("#needs input[value=video]").click(force=True); c.locator("#needs input[value=music]").click(force=True)
            eq("picks",c.locator(".pick b").all_text_contents(),["Google AI","Suno"]); c.locator('#advice [data-id=runway]').click(); eq("prefer","Runway" in c.locator(".pick b").all_text_contents(),True); act("unprefer"); c.locator("#often input[value=weekly]").click(force=True); c.evaluate("scrollTo(0,0)"); snap("ask")
            act("adopt"); eq("preset",sorted(c.locator("#uses input:checked").evaluate_all("e=>e.map(x=>x.value)")),["google","suno"]); eq("weekly",c.locator("[name=weekly][value='1']").is_checked(),True)
            job("每週直播",d(4),d(60),["google","suno"],True); eq("weeks",c.locator(".chip").count(),18); snap("weekly"); eq("toast clear",c.evaluate("(()=>{const t=document.getElementById('toast').getBoundingClientRect(),h=document.getElementById('headline').getBoundingClientRect();return innerWidth>760||t.bottom<=h.top})()"),True); eq("no price","次月費" in head(),True)
            act("urgent"); snap("urgent"); c.locator("[data-act=bought][data-id=google]").click(); go("ask"); eq("have first",c.locator(".pick span:last-child").first.inner_text(),"已經訂了")
            go("subs"); act("pick"); c.fill("#search","我的工具<i>"); c.locator("#found .primary").click(); eq("custom",vis(".sub").count(),3); vis(".sub:last-child [data-key=price]").fill("abc"); eq("price err","整數" in vis(".sub:last-child .note").inner_text(),True)
            vis(".sub:last-child summary").click(); snap("more"); vis(".sub:last-child [data-act=remove-service]").click(); eq("removed",vis(".sub").count(),2)
            go("todo")
            act("calendar"); eq("gcal","dates=" in c.locator("#events a").first.get_attribute("href"),True)
            with c.expect_download() as dl: act("ics")
            c.locator("#calendar-dialog [data-act=close]").click(); eq("ics","BEGIN:VEVENT" in open(dl.value.path(),encoding="utf-8").read(),True)
            old=c.evaluate("localStorage.getItem('job-switch-2')"); act("backup"); eq("backup",c.input_value("#backup-text"),old); c.fill("#backup-text",old[:-9]); act("restore"); eq("bad backup","不完整" in c.inner_text("#backup-error"),True)
            c.fill("#backup-text",'{"v":3,"ready":true,"services":[{"id":"suno","name":"Suno","price":"330","on":true,"next":"9999-01-01"}],"jobs":[{"id":"x","name":"萬年","start":"0001-01-01","end":"9999-12-31","weekly":true,"uses":["suno"]},{"id":"y","name":"正常","start":"%s","end":"%s","weekly":false,"uses":["suno"]}],"log":[]}'%(d(5),d(9))); act("restore"); eq("far job dropped",c.locator("#jobs button").count(),1); act("undo"); act("backup")
            c.fill("#backup-text",'{"v":3,"ready":true,"services":[],"jobs":[],"log":[]}'); act("restore"); eq("restored",c.locator(".sub").count(),0); act("undo"); eq("undo restore",c.evaluate("localStorage.getItem('job-switch-2')"),old)
            c.evaluate("""localStorage.setItem('job-switch-2',JSON.stringify({ready:true,services:[{id:'chatgpt',name:'ChatGPT',price:'650',on:true,next:'%s',canceled:false},{id:'claude',name:'Claude',price:'650',on:false,next:'',canceled:false}],jobs:[],log:[]}))"""%d(9)); c.goto(U+"#subs"); c.reload(); eq("migrate",vis(".sub").count(),1)
            go("todo"); live=lambda:c.locator("#steps .tick input:not(:disabled)").count(); n=live(); c.locator("#steps .tick input").first.click(); eq("tick stays",(n,live(),c.locator("#steps .ticked").count()),(1,0,1)); snap("ticked"); act("undo"); eq("untick",(live(),c.locator("#steps .ticked").count()),(1,0)); c.locator("#steps .tick input").first.click(); go("subs"); c.wait_for_timeout(100); eq("toast gone",c.locator("#toast").is_visible(),False); go("todo"); eq("cleared",c.locator("#steps .ticked").count(),0)
            c.evaluate("localStorage.setItem('job-switch-2','{x')"); c.goto(U+"#"); c.reload(); eq("corrupt",c.evaluate("document.body.dataset.view"),"start")
            n=len(errs); c.evaluate("document.body.insertAdjacentHTML('beforeend','<img src=data:, onerror=window.hacked=1>')"); c.wait_for_timeout(200); eq("csp blocks",(c.evaluate("!!window.hacked"),len(errs)>n),(False,True)); del errs[n:]
    except Exception as x: bad.append(str(x)[:300]+' line '+str(x.__traceback__.tb_lineno)); c.screenshot(path=f"{S}/v_fail{who}{w}.png")
    print(w,who,"FAIL" if bad or errs else "OK",bad,errs[:3]); b.close()
sys.exit(bool(bad or errs))
