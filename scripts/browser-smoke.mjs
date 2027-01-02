/* Browser-only regression tests. The chart fixture is generated inside CI, never shipped. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const { chromium }=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE+"/index.mjs").href);
async function run(){
 fs.mkdirSync("browser-smoke-output",{recursive:true});
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [360,390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600});
   await page.route("**/api/chart/drawings?*",route=>route.fulfill({contentType:"application/json",body:JSON.stringify({ok:true,data:[]})}));
   await page.goto("http://127.0.0.1:3100/",{waitUntil:"domcontentloaded"});
   const heading=page.locator(".zx-site-hero h1");
   await heading.waitFor();
   assert.equal(await heading.textContent(),"Clarity before every trade.");
   const video=page.locator(".zx-hero-media video");
   await video.waitFor();
   assert.equal(await video.locator("source").getAttribute("src"),"/media/zerion-x1-loop.mp4");
   assert.ok((await page.request.get("http://127.0.0.1:3100/media/zerion-x1-loop.mp4")).ok(),"Hero video must be served");
   const preview=page.locator(".zx-product");
   await preview.waitFor();
   await preview.getByRole("button",{name:"Strategy lab",exact:true}).click();
   await preview.getByRole("heading",{name:"Strategy lab",exact:true}).waitFor();
   assert.equal(await preview.getByRole("button",{name:"Strategy lab",exact:true}).getAttribute("aria-pressed"),"true");
   await preview.getByRole("button",{name:"Risk & execution",exact:true}).click();
   await preview.getByRole("heading",{name:"Risk & execution",exact:true}).waitFor();
   const faq=page.locator(".zx-faq-list details").first();
   await faq.locator("summary").click();
   assert.equal(await faq.getAttribute("open"),"");
   assert.equal(await page.locator(".zx-capability").count(),6);
   assert.equal(await page.locator(".zx-plan").count(),3);
   const glass=await preview.evaluate(el=>getComputedStyle(el).backdropFilter);
   assert.match(glass,/blur/);
   // Check rendered foreground against actual composited background, not only DOM visibility.
   const contrastFailures=await page.evaluate(()=>{
    const root=document.querySelector("#zerion-public-site");
    const canvas=document.createElement("canvas");canvas.width=canvas.height=1;const ctx=canvas.getContext("2d");
    const rgba=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data);};
    const over=(fg,bg)=>{const a=fg[3]/255;return [0,1,2].map(i=>fg[i]*a+bg[i]*(1-a)).concat(255);};
    const lum=c=>c.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0);
    const bg=el=>{const stack=[];for(let n=el;n;n=n.parentElement)stack.unshift(n);return stack.reduce((c,n)=>over(rgba(getComputedStyle(n).backgroundColor),c),[255,255,255,255]);};
    const errors=[];
    for(const selector of ["#zerion-public-site","#zerion-public-site .zx-site-main","#zerion-public-site .glass-panel"]){for(const el of document.querySelectorAll(selector)){if(lum(bg(el))<.65)errors.push("Unexpected dark background on "+el.className);}}
    const selectors=[".zx-trust-line>span",".zx-editorial-section h2",".zx-editorial-section h3",".zx-editorial-section p",".zx-editorial-section li",".zx-editorial-section .zx-plan-price",".zx-plan-price small",".zx-faq-list summary",".zx-final-cta h2",".zx-final-cta p",".zx-product-tabs button",".zx-product-top>span",".zx-editorial-section a",".zx-final-cta a"];
    for(const el of root.querySelectorAll(selectors.join(","))){if(!el.getClientRects().length||!el.textContent.trim())continue;const style=getComputedStyle(el),back=bg(el),fore=over(rgba(style.color),back);const a=lum(fore),b=lum(back),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(ratio<4.5||Number(style.opacity)<.95)errors.push(el.textContent.trim().slice(0,75)+": "+ratio.toFixed(2));}
    return errors;
   });
   assert.deepEqual(contrastFailures,[],"Landing contrast regression at "+width+"px");
   await page.screenshot({path:"browser-smoke-output/landing-"+width+".png",fullPage:true});
   const font=await heading.evaluate(el=>getComputedStyle(el).fontFamily);
   assert.match(font,/system-ui|sans-serif/i);
   const fit=await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2);
   assert.ok(fit,"Landing page overflows viewport "+width);
   if(width<600){
    await page.getByRole("button",{name:"Open menu",exact:true}).click();
    await page.getByRole("navigation",{name:"Mobile navigation"}).waitFor();
    await page.getByRole("button",{name:"Close menu",exact:true}).click();
   }
   for(const mode of ["signup","login"]){
    await page.goto("http://127.0.0.1:3100/"+mode,{waitUntil:"domcontentloaded"});
    const age=page.locator('input[name="adult"]'),policy=page.locator('input[name="policies"]');
    const google=page.getByRole("button",{name:"Continue with Google",exact:true});
    const submit=page.locator('button[type="submit"]');
    await age.waitFor();
    assert.equal(await age.isChecked(),false);
    assert.equal(await policy.isChecked(),false);
    assert.equal(await google.isDisabled(),true);
    assert.equal(await submit.isDisabled(),true);
    await age.check();
    assert.equal(await google.isDisabled(),true);
    await policy.check();
    await page.waitForFunction(()=>!document.querySelector(".zx-google-button").disabled&&!document.querySelector(".zx-auth-submit").disabled);
    await policy.uncheck();
    assert.equal(await google.isDisabled(),true);
    assert.equal(await submit.isDisabled(),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),"Auth page overflows "+width);
    await page.screenshot({path:"browser-smoke-output/"+mode+"-"+width+".png",fullPage:true});
   }
   await page.route("**/api/live/reconcile",route=>route.fulfill({contentType:"application/json",body:'{"ok":true}'}));
   let inboxCalls=0;const mockNotice={id:"ci-notice",title:"CI notification — sample only",body:"A long notification must stay compact and must not cover the entire workspace.",kind:"info",created_at:"2025-01-01T00:00:00Z"};
   await page.route("**/api/notifications/inbox",route=>route.fulfill({contentType:"application/json",body:JSON.stringify({data:{notifications:++inboxCalls>1?[mockNotice]:[]}})}));
   await page.goto("http://127.0.0.1:3100/ci-dashboard-preview",{waitUntil:"domcontentloaded"});
   await page.getByRole("heading",{name:"Your trading command center"}).waitFor();
   const dashboardContrast=await page.evaluate(()=>{
    const c=document.createElement("canvas");c.width=c.height=1;const x=c.getContext("2d");
    const rgba=v=>{x.clearRect(0,0,1,1);x.fillStyle=v;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data];};
    const over=(f,b)=>{const a=f[3]/255;return [0,1,2].map(i=>f[i]*a+b[i]*(1-a)).concat(255)};
    const lum=v=>v.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0);
    const errors=[];
    for(const e of document.querySelectorAll(".zx-home-command h2,.zx-home-command h3,.x1-hero-value strong,.x1-hero-value span,.x1-metric-card span,.x1-metric-card strong,.x1-metric-card small,.x1-setup-row span,.x1-summary-list span,.x1-summary-list strong,.x1-position-list span,.x1-position-list strong")){
      const chain=[];for(let n=e;n;n=n.parentElement)chain.unshift(n);
      const bg=chain.reduce((b,n)=>over(rgba(getComputedStyle(n).backgroundColor),b),[255,255,255,255]);
      const fg=over(rgba(getComputedStyle(e).color),bg),a=lum(fg),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      if(ratio<4.5)errors.push(e.textContent.trim()+": "+ratio.toFixed(2));
    }return errors;
   });
   assert.deepEqual(dashboardContrast,[],"Dashboard contrast regression at "+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),"Dashboard overflows "+width);
   const toast=page.locator(".zx-live-toast");await toast.waitFor({timeout:12000});
   const bounds=await toast.boundingBox();assert.ok(bounds&&bounds.height<=180&&bounds.x>=0&&bounds.x+bounds.width<=width+2,"Notification overlaps viewport "+width);
   await page.getByRole("button",{name:"Dismiss notification"}).click();
   await page.getByRole("button",{name:"Open notifications"}).click();
   await page.getByRole("region",{name:"Notification inbox"}).waitFor();
   await page.getByRole("button",{name:"Close notifications"}).click();
   await page.screenshot({path:"browser-smoke-output/dashboard-"+width+".png",fullPage:true});
   await page.goto("http://127.0.0.1:3100/ci-chart-preview",{waitUntil:"domcontentloaded"});
   const chart=page.locator(".zx-terminal-canvas"),status=chart.locator(".zx-chart-ohlc");
   await chart.waitFor();
   await page.waitForFunction(()=>Number(document.querySelector(".zx-pro-chart-stage canvas")?.getAttribute("width"))>100);
   const tools=chart.locator("details.neo-tools > summary");
   await tools.click();
   await chart.getByRole("button",{name:"Zoom in",exact:true}).waitFor();
   const count=()=>status.getAttribute("data-visible-count").then(Number);
   const offset=()=>status.getAttribute("data-history-offset").then(Number);
   assert.ok(await chart.locator(".zx-chart-toolbar button").evaluateAll(buttons=>buttons.length>0&&buttons.every(b=>b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().height>=42)),"Chart control clipped at "+width);
   const initial=await count();
   await chart.getByRole("button",{name:"Zoom in",exact:true}).click();
   await page.waitForFunction(n=>Number(document.querySelector(".zx-chart-ohlc").dataset.visibleCount)<n,initial);
   const smaller=await count();
   await chart.getByRole("button",{name:"Zoom out",exact:true}).click();
   await page.waitForFunction(n=>Number(document.querySelector(".zx-chart-ohlc").dataset.visibleCount)>n,smaller);
   await chart.getByRole("button",{name:"Earlier candles"}).click();
   assert.ok(await offset()>0);
   await chart.getByRole("button",{name:"Latest",exact:true}).click();
   assert.equal(await offset(),0);
   const cursor=chart.getByRole("button",{name:"Crosshair / pan",exact:true});
   assert.equal(await cursor.getAttribute("aria-pressed"),"true");
   const colors=await cursor.evaluate(el=>{const ctx=document.createElement("canvas").getContext("2d");const convert=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3)};return {fg:convert(getComputedStyle(el).color),bg:convert(getComputedStyle(el).backgroundColor)};});
   function luminance(color){return color.map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0)}
   const a=luminance(colors.fg),b=luminance(colors.bg);
   assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,"Selected chart control lacks contrast");
   const stage=chart.locator(".zx-pro-chart-stage");
   const drawingCount=()=>status.getAttribute("data-drawing-count").then(Number);
   const beforeDraw=await drawingCount();
   await chart.getByRole("button",{name:"Quick draw",exact:true}).click();
   await tools.click();
   const box=await stage.boundingBox();assert.ok(box&&box.width>100);
   await stage.click({position:{x:Math.floor(box.width*.4),y:Math.floor(box.height*.25)}});
   const quick=chart.getByRole("group",{name:"Quick drawing tools"});
   await quick.waitFor();
   await quick.getByRole("button",{name:"Horizontal line",exact:true}).click();
   assert.equal(await drawingCount(),beforeDraw+1);
   await stage.focus();
   await stage.press("Shift+F10");
   await quick.waitFor();
   await quick.getByRole("button",{name:"Fibonacci retracement",exact:true}).click();
   await stage.click({position:{x:Math.floor(box.width*.65),y:Math.floor(box.height*.3)}});
   assert.equal(await drawingCount(),beforeDraw+2);
   await tools.click();
   await chart.getByRole("button",{name:"Undo",exact:true}).click();
   assert.equal(await drawingCount(),beforeDraw+1);
   await page.screenshot({path:"browser-smoke-output/chart-"+width+".png",fullPage:true});
   await page.close();
  }
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
