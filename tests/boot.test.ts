import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

/** One opening of the page. `store` lives on between openings, as sessionStorage does. */
const script=readFileSync(new URL("../app/boot-retry.js",import.meta.url),"utf8");
function open(store:Map<string,string>|null,{online=true}={}) {
  const heard:Record<string,((event:object)=>void)[]>={},timers:{at:number;run:()=>void}[]=[],line={textContent:""};
  const page={screen:"boot",reloads:0,now:0,line,
    fire:(type:string,event:object={})=>heard[type]?.forEach(run=>run(event)),
    pass(ms:number){const end=page.now+ms;for(;;){timers.sort((a,b)=>a.at-b.at);if(!timers.length||timers[0].at>end)break;const next=timers.shift()!;page.now=next.at;next.run();}page.now=end;}};
  runInNewContext(script,{
    sessionStorage:{getItem:(k:string)=>{if(!store)throw new Error("blocked");return store.get(k)??null;},setItem:(k:string,v:string)=>store!.set(k,v),removeItem:(k:string)=>store!.delete(k)},
    document:{querySelector:(q:string)=>q===".boot p"?page.screen==="boot"?line:null:q===".boot"?page.screen==="boot":q.includes(".table-shell")&&["table","lobby"].includes(page.screen)},
    location:{reload:()=>page.reloads++},navigator:{onLine:online},
    addEventListener:(type:string,run:(event:object)=>void)=>(heard[type]??=[]).push(run),
    setTimeout:(run:()=>void,ms:number)=>timers.push({at:page.now+ms,run}),
  });
  return page;
}
const lostScript={target:{tagName:"SCRIPT"}},lostStyles={target:{tagName:"LINK",rel:"stylesheet"}};

// A file is missing for a while: it waits longer each time, then gives up with a message.
const store=new Map<string,string>(),waits=[1500,4000,8000,15000];
for(const wait of waits){
  const page=open(store);page.fire("error",lostScript);page.fire("error",lostScript);
  page.pass(wait-1);assert.equal(page.reloads,0);assert.match(page.line.textContent,/Updating/);
  page.pass(2);assert.equal(page.reloads,1,"one reload per opening");
}
const last=open(store);last.fire("error",lostScript);last.pass(120000);
assert.equal(last.reloads,0,"never reloads forever");assert.match(last.line.textContent,/still being updated/);
// Once the game opens, the count starts over.
const well=open(store);well.screen="home";well.fire("load");well.pass(3000);assert.equal(store.size,0);
// Missing styles leave a page that runs but looks broken, so that reloads too.
const bare=open(new Map());bare.screen="home";bare.fire("error",lostStyles);bare.pass(1500);assert.equal(bare.reloads,1);
// A picture or icon doesn't matter, and nor does a script the game managed without.
for(const target of [{tagName:"IMG"},{tagName:"LINK",rel:"icon"},undefined]){const page=open(new Map());page.fire("error",{target});page.pass(60000);assert.equal(page.reloads,0);}
const recovered=open(new Map());recovered.fire("error",lostScript);recovered.screen="home";recovered.pass(60000);assert.equal(recovered.reloads,0);
// The home page stayed open through a release, and the connection code it needs now is gone.
const stale=open(new Map());stale.screen="home";stale.fire("vite:preloadError");stale.pass(1500);assert.equal(stale.reloads,1);
// Never in a lobby or a game, offline, or where it couldn't count.
for(const screen of ["table","lobby"]){const page=open(new Map());page.fire("error",lostStyles);page.fire("vite:preloadError");page.screen=screen;page.pass(60000);assert.equal(page.reloads,0,screen);}
const offline=open(new Map(),{online:false});offline.fire("error",lostScript);offline.pass(60000);assert.equal(offline.reloads,0);
const blocked=open(null);blocked.fire("error",lostScript);blocked.pass(60000);assert.equal(blocked.reloads,0);
// Both pages have somewhere to show the message, and the builder puts the script ahead of the game's files.
for(const name of ["index.html","board-preview/index.html"]){
  const html=readFileSync(new URL("../"+name,import.meta.url),"utf8");
  assert(html.includes("<p></p></div></div>")&&html.includes('<meta charset="utf-8" />'),name);
}
assert(readFileSync(new URL("../vite.config.ts",import.meta.url),"utf8").includes("boot-retry.js"));
console.log("Page start checks passed: missing files are retried 4 times at most, never during a game.");
