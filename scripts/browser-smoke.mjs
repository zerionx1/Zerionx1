/* Browser-only regression tests. The chart fixture is generated inside CI, never shipped. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const { chromium }=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE+"/index.mjs").href);
async function run(){
 fs.mkdirSync("browser-smoke-output",{recursive:true});
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [360,390,1280]){
   const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600});
   await page.route("**/api/chart/drawings?*",route=>route.fulfill({contentType:"application/json",body:JSON.stringify({ok:true,data:[]})}));
   await page.goto("http://127.0.0.1:3100/",{waitUntil:"domcontentloaded"});
   const heading=page.locator(".zx-site-hero h1");
   await heading.waitFor();
   assert.match(await heading.textContent(),/clearer perspective/);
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
