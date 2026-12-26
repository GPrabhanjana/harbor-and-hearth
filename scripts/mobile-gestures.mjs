import assert from "node:assert/strict";
import {chromium} from "file:///C:/Users/user/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1}),page=await context.newPage();page.setDefaultTimeout(8000);
 await page.goto("http://127.0.0.1:4175/board-preview/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Road",exact:true}).tap();
 const client=await context.newCDPSession(page);
 const point=await page.locator(".hex").nth(12).evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}});
 const touch=(x,y,id)=>({x,y,id,radiusX:7,radiusY:7,force:1});
 await client.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[touch(point.x-30,point.y,1),touch(point.x+30,point.y,2)]});
 let prior=1;
 for(const spread of [40,50,60,70]){
  await client.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[touch(point.x-spread,point.y,1),touch(point.x+spread,point.y,2)]});
  await page.waitForTimeout(50);
  const zoom=Number(await page.locator(".board-svg").getAttribute("data-zoom"));assert(zoom>prior,"Pinch must continue across multiple moves");prior=zoom;
 }
 await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});assert.equal(await page.locator(".board-confirm").count(),0,"Pinch must not place a piece");
 const start=await page.locator(".hex").evaluateAll(els=>{const el=els.find(e=>{const r=e.getBoundingClientRect();return r.x>50&&r.y>170&&r.right<340&&r.bottom<620});const r=el.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
 await client.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[touch(start.x,start.y,3)]});
 const boxes=[];
 for(const delta of [12,24,36,48]){await client.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[touch(start.x+delta,start.y+delta/2,3)]});await page.waitForTimeout(50);boxes.push(await page.locator(".board-svg").getAttribute("viewBox"));}
 assert(new Set(boxes).size>=3,"Drag beginning on a tile must keep moving after capture transfer");
 await client.send("Input.dispatchTouchEvent",{type:"touchCancel",touchPoints:[]});assert.equal(await page.locator(".board-confirm").count(),0);
 await page.getByRole("button",{name:"Fit whole island"}).tap();
 await page.locator(".edge-selectable .edge-touch-hit").first().tap();await page.getByRole("button",{name:"Cancel placement"}).tap();
 await page.getByRole("button",{name:"Building costs and rules"}).tap();await page.getByRole("button",{name:"Close panel",exact:true}).tap();
 await page.waitForTimeout(50);
 assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("aria-label")),"Building costs and rules");
 await page.getByRole("button",{name:"Players and chat",exact:true}).tap();await page.getByRole("button",{name:"Close players and chat",exact:true}).tap();
 await page.waitForTimeout(50);
 assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("aria-label")),"Players and chat");
 await page.getByRole("button",{name:"Players and chat",exact:true}).tap();await page.getByRole("button",{name:"Counteroffer",exact:true}).first().tap();
 await page.waitForTimeout(50);
 assert(await page.evaluate(()=>!!document.activeElement?.closest(".mobile-trade-sheet")),"Counter must transfer focus to trade");
 await page.getByRole("button",{name:"Close trade"}).tap();
 await page.getByRole("button",{name:"Players and chat",exact:true}).tap();await page.getByRole("textbox",{name:"Table chat"}).fill("Keyboard");
 await page.setViewportSize({width:390,height:250});await page.waitForTimeout(100);
 const input=await page.getByRole("textbox",{name:"Table chat"}).boundingBox();assert(input.y>=0&&input.y+input.height<=250,"Composer must remain visible above keyboard");
 await page.screenshot({path:"docs/mobile-review/verified/390x250-keyboard.png",animations:"disabled"});
 await page.setViewportSize({width:568,height:320});
 await page.goto("http://127.0.0.1:4175/board-preview/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Game menu",exact:true}).tap();await page.getByRole("button",{name:"Try a seven",exact:true}).tap();
 for(let player=0;player<3;player++){
  const heading=await page.locator(".discard-dialog h2").textContent();
  const required=Number(heading.match(/Choose (\d+)/)?.[1]);assert(required>0,"Discard player must have a selection");
  for(let n=0;n<required;n++)await page.locator(".discard-dialog .quantity-stepper button:last-child:not(:disabled)").first().tap();
  const confirm=page.getByRole("button",{name:"Discard "+required,exact:true});
  const box=await confirm.boundingBox();assert(box.y>=0&&box.y+box.height<=320,"Discard confirmation must stay visible in short landscape");
  if(player===0)await page.screenshot({path:"docs/mobile-review/verified/568x320-discard-confirm.png",animations:"disabled"});
  await confirm.tap();await page.waitForTimeout(1250);
 }
 assert.equal(await page.locator(".discard-dialog").count(),0,"Every discard must complete");
 await page.locator(".tiles .selectable").first().tap();await page.getByRole("button",{name:"Confirm Move raider"}).tap();
 if(await page.locator(".victim-options").count())await page.locator(".victim-options button").first().tap();
 assert.equal(await page.locator(".tiles .selectable").count(),0,"Raider move must complete");
 for(const [width,height]of [[320,568],[844,390]]){
  await page.setViewportSize({width,height});await page.goto("http://127.0.0.1:4175/board-preview/",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Game menu",exact:true}).tap();
  await page.getByLabel("Preview island size").selectOption("grand");
  await page.waitForTimeout(100);assert.equal(await page.locator(".board-svg").getAttribute("data-map-size"),"52");
  await page.keyboard.press("Escape");
  await page.screenshot({path:"docs/mobile-review/verified/"+width+"x"+height+"-grand.png",animations:"disabled"});
 }

 await context.close();
 console.log("Real touch checks passed: multi-step pinch, tile-start drag, cancellation, confirmation, modal focus return, counter focus transfer, 250px keyboard viewport, all three discards, raider placement, and Grand map views.");
}finally{await browser.close();}
