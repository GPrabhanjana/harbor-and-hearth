import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {chromium} from "file:///C:/Users/user/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";
const dir="docs/mobile-review/verified";mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
const report=[];const failures=[];
async function bounds(page,label){
 const data=await page.evaluate(()=>({viewport:{w:innerWidth,h:innerHeight},scroll:document.documentElement.scrollWidth,
  dialogs:[...document.querySelectorAll('[role="dialog"]')].map(el=>{const r=el.getBoundingClientRect();return {name:el.getAttribute("aria-label"),x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}}),
  small:[...document.querySelectorAll('button:not(:disabled),input,select')].filter(el=>{const r=el.getBoundingClientRect();return r.width&&r.height&&getComputedStyle(el).visibility!=="hidden"&&!el.closest('[aria-hidden="true"],[inert]')}).map(el=>{const r=el.getBoundingClientRect();return {name:el.getAttribute("aria-label")||el.textContent,w:r.width,h:r.height}}).filter(el=>el.w<43.5||el.h<43.5)}));
 assert(data.scroll<=data.viewport.w+1,label+": horizontal document overflow");
 for(const d of data.dialogs)assert(d.x>=-1&&d.y>=-1&&d.right<=data.viewport.w+1&&d.bottom<=data.viewport.h+1,label+": dialog outside viewport "+JSON.stringify(d));
 report.push({label,...data});
}
async function shot(page,size,name){await page.screenshot({path:dir+"/"+size+"-"+name+".png",animations:"disabled"});}
async function preview(page){await page.goto("http://127.0.0.1:4175/board-preview/",{waitUntil:"networkidle"});}
try{
 for(const [width,height]of [[320,568],[390,844],[430,932],[568,320],[667,375],[844,390],[932,430],[768,1024],[1024,768],[1440,900]]){
  const size=width+"x"+height,context=await browser.newContext({viewport:{width,height},isMobile:width<1000,hasTouch:true,deviceScaleFactor:1});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(7000);page.on("pageerror",error=>errors.push(error.message));
  try{
   await preview(page);await bounds(page,size+" board");await shot(page,size,"board");
   const compact=await page.evaluate(()=>matchMedia("(max-width: 900px), (max-height: 540px) and (max-width: 1100px), (pointer: coarse) and (max-width: 1100px)").matches);
   if(compact){
    await page.getByRole("button",{name:"Zoom in",exact:true}).tap();assert(Number(await page.locator(".board-svg").getAttribute("data-zoom"))>1);
    await page.getByRole("button",{name:"Fit whole island"}).tap();
    const roads=await page.locator(".road-piece").count();
    await page.getByRole("button",{name:"Road",exact:true}).tap();
    await page.locator(".edge-selectable .edge-touch-hit").first().tap();
    await page.getByRole("group",{name:"Confirm board placement"}).waitFor();
    assert.equal(await page.locator(".road-piece").count(),roads,"Preview must not spend cards");
    await shot(page,size,"placement");
    await page.getByRole("button",{name:"Confirm Place road"}).tap();
    assert.equal(await page.locator(".road-piece").count(),roads+1);
    await preview(page);
   }
   await page.getByRole("button",{name:"Open trade",exact:true}).tap();
   await page.getByRole("button",{name:"Add Timber to you give",exact:true}).tap();
   await page.getByRole("button",{name:"Add Ore to you get",exact:true}).tap();
   await bounds(page,size+" trade");await shot(page,size,"trade");
   await page.getByRole("button",{name:"Post offer",exact:true}).tap();
   if(compact)await page.getByRole("button",{name:"Players and chat",exact:true}).tap();
   await page.getByRole("button",{name:"Counteroffer",exact:true}).first().tap();
   if(compact){await page.locator(".mobile-trade-sheet").waitFor();assert.equal(await page.locator(".mobile-social-sheet").count(),0,"Counter must close social sheet");}
   await bounds(page,size+" counter");await shot(page,size,"counter");
   await page.getByRole("button",{name:"Close trade",exact:true}).tap();
   await page.getByRole("button",{name:"Building costs and rules",exact:true}).tap();
   await page.getByRole("dialog").filter({has:page.getByRole("heading",{name:"Game guide"})}).waitFor();
   await page.getByText("Player offers & counteroffers",{exact:true}).tap();
   await bounds(page,size+" guide");await shot(page,size,"guide");
   await page.getByRole("button",{name:"Close panel",exact:true}).tap();
   if(compact){
    await page.getByRole("button",{name:"Players and chat",exact:true}).tap();
    await bounds(page,size+" social");await shot(page,size,"social");
    await page.getByRole("textbox",{name:"Table chat"}).fill("Mobile test");
    assert.equal(await page.getByRole("textbox",{name:"Table chat"}).evaluate(el=>getComputedStyle(el).fontSize),"16px");
    await page.getByRole("button",{name:"Send message",exact:true}).tap();
    assert(await page.locator(".table-log").innerText().then(t=>t.includes("Mobile test")));
    await page.getByRole("button",{name:"Close players and chat",exact:true}).tap();
   }
   await page.getByRole("button",{name:"Game menu",exact:true}).tap();
   await page.getByRole("button",{name:"Try a seven",exact:true}).tap();
   await page.locator(".discard-dialog").waitFor();await bounds(page,size+" discard");await shot(page,size,"discard");
   assert.equal(errors.length,0,"Browser errors: "+errors.join("; "));
   console.log(size+" interaction checks passed");
  }catch(error){failures.push({size,error:error.message});console.log(size+" FAILED: "+error.message);await shot(page,size,"failure");}
  await context.close();
 }
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1}),page=await context.newPage();
 await page.goto("http://127.0.0.1:4175/",{waitUntil:"networkidle"});await shot(page,"390x844","home");
 await page.getByRole("textbox",{name:"Your name"}).fill("WWWWWWWWWWWWWWWWWWWW");
 await page.setViewportSize({width:390,height:390});await bounds(page,"390 keyboard-height name");await shot(page,"390x390","name-keyboard");
 await page.setViewportSize({width:390,height:844});
 await page.getByRole("button",{name:"Create room",exact:true}).tap();
 await page.getByRole("heading",{name:"Lobby",exact:true}).waitFor();
 assert.equal(await page.locator(".seat").count(),8);
 await bounds(page,"390 lobby");await shot(page,"390x844","lobby");
 await page.setViewportSize({width:844,height:390});await bounds(page,"844 rotated lobby");await shot(page,"844x390","lobby");
 await page.getByRole("button",{name:"Leave room",exact:true}).tap();await page.getByRole("button",{name:"Create room",exact:true}).waitFor();await shot(page,"844x390","home");
 await preview(page);
 await page.getByRole("button",{name:"Open trade",exact:true}).tap();
 await page.getByRole("button",{name:"Add Timber to you give",exact:true}).tap();
 await page.setViewportSize({width:390,height:844});await bounds(page,"rotation preserves trade");
 assert.equal(await page.locator('.trade-card-picker[aria-label="You give"] output[aria-label="Timber quantity"]').textContent(),"1");
 await page.getByRole("button",{name:"Close trade",exact:true}).tap();
 await page.getByRole("button",{name:"Players and chat",exact:true}).tap();await page.getByRole("textbox",{name:"Table chat"}).fill("Keyboard draft");
 await page.setViewportSize({width:390,height:340});await bounds(page,"keyboard-height chat");await shot(page,"390x340","chat-keyboard");
 await context.close();
}finally{await browser.close();writeFileSync(dir+"/results.json",JSON.stringify({report,failures},null,2));}
console.log(JSON.stringify({checks:report.length,failures,smallTargets:report.filter(r=>r.small.length).map(r=>({label:r.label,small:r.small}))},null,2));
if(failures.length)process.exitCode=1;
