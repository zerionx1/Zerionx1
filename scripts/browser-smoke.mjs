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
    for(const selector of ["#zerion-public-site","#zerion-public-site .zx-site-main","#zerion-public-site .glass-panel"]){for(const el of document.querySelectorAll(selector)){if(lum(bg(el))>.12)errors.push("Light background on "+el.className);}}
    const selectors=[".zx-trust-line>span",".zx-editorial-section h2",".zx-editorial-section h3",".zx-editorial-section p",".zx-editorial-section li",".zx-editorial-section .zx-plan-price",".zx-plan-price small",".zx-faq-list summary",".zx-final-cta h2",".zx-final-cta p",".zx-product-tabs button",".zx-product-top>span",".zx-editorial-section a",".zx-final-cta a"];
    for(const el of root.querySelectorAll(selectors.join(","))){if(!el.getClientRects().length||!el.textContent.trim())continue;const style=getComputedStyle(el),back=bg(el),fore=over(rgba(style.color),back);const a=lum(fore),b=lum(back),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(ratio<4.5||Number(style.opacity)<.95)errors.push(el.textContent.trim().slice(0,75)+": "+ratio.toFixed(2));}
    return errors;
   });
   assert.deepEqual(contrastFailures,[],"Landing contrast regression at "+width+"px");
   await page.screenshot({path:"browser-smoke-output/landing-"+width+".png",fullPage:true});
   const font=await heading.evaluate(el=>getComputedStyle(el).fontFamily);
   assert.match(font,/Arial|Helvetica|sans-serif/i);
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
   await page.goto("http://127.0.0.1:3100/ci-chart-preview",{waitUntil:"domcontentloaded"});
   const chart=page.locator(".zx-terminal-canvas"),status=chart.locator(".zx-chart-ohlc");
   await chart.waitFor();
   await page.waitForFunction(()=>document.querySelector("canvas")?.width>100);
   const count=()=>status.getAttribute("data-visible-count").then(Number);
   const offset=()=>status.getAttribute("data-history-offset").then(Number);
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
   const cursor=chart.getByRole("button",{name:"cursor",exact:true});
   assert.equal(await cursor.getAttribute("aria-pressed"),"true");
   const colors=await cursor.evaluate(el=>{const ctx=document.createElement("canvas").getContext("2d");const convert=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3)};return {fg:convert(getComputedStyle(el).color),bg:convert(getComputedStyle(el).backgroundColor)};});
   function luminance(color){return color.map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0)}
   const a=luminance(colors.fg),b=luminance(colors.bg);
   assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,"Selected chart control lacks contrast");
   await page.screenshot({path:"browser-smoke-output/chart-"+width+".png",fullPage:true});
   await page.close();
  }
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
