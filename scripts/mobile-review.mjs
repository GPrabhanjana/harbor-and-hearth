import {chromium} from "file:///C:/Users/user/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";
import {mkdirSync,writeFileSync} from "node:fs";
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
const dir="docs/mobile-review/"+(process.argv[2]||"baseline");mkdirSync(dir,{recursive:true});
const results=[];
try{for(const [width,height] of [[390,844],[844,390],[320,568]]){
 const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:4175/board-preview/",{waitUntil:"networkidle"});
 await page.screenshot({path:dir+"/"+width+"x"+height+"-board.png"});
 results.push({width,height,errors,layout:await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,board:document.querySelector(".board-svg").getBoundingClientRect().toJSON(),buttons:[...document.querySelectorAll("button")].filter(e=>e.getBoundingClientRect().width).map(e=>({name:e.getAttribute("aria-label")||e.textContent,w:Math.round(e.getBoundingClientRect().width),h:Math.round(e.getBoundingClientRect().height)}))}))});
 await context.close();
}}finally{await browser.close();}
writeFileSync(dir+"/results.json",JSON.stringify(results,null,2));console.log(JSON.stringify(results));
