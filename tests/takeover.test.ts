import assert from "node:assert/strict";
import {AsyncLocalStorage} from "node:async_hooks";
import {EventEmitter} from "node:events";
import {GuestLink,HostLink,savedRoom} from "../lib/room-link.ts";
import {createRoom,joinRoom,newToken,SeatLink,type Entry} from "../lib/room-seat.ts";
import {storedBackup} from "../lib/room-backup.ts";
import {RoomClient} from "../lib/room-client.ts";
import type {PublicState} from "../lib/game.ts";

// Each player is a device with its own storage and network. Whatever runs on a device keeps running as that device.
type Device={name:string;store:Map<string,string>;online:boolean};
const current=new AsyncLocalStorage<Device>(),here=()=>current.getStore()!;
Object.defineProperty(globalThis,"navigator",{value:{},configurable:true});
const area=()=>here().store;
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:new Proxy({getItem:(k:string)=>area().get(k)??null,setItem:(k:string,v:string)=>void area().set(k,v),removeItem:(k:string)=>void area().delete(k)},{ownKeys:()=>[...area().keys()],getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})})});
const service=new Map<string,Peer>(),blocked=new Map<Device,Device>();let anonymous=0;
const reaches=(a:Device,b:Device)=>a.online&&b.online&&blocked.get(a)!==b&&blocked.get(b)!==a;
class Emitter extends EventEmitter{device=here();say(event:string,...args:unknown[]){setTimeout(()=>current.run(this.device,()=>this.emit(event,...args)),1);}}
class Connection extends Emitter{
 open=false;other!:Connection;
 send(data:string){assert.equal(typeof data,"string");if(this.open&&reaches(this.device,this.other.device))setTimeout(()=>this.other.open&&current.run(this.other.device,()=>this.other.emit("data",data)),1);}
 // A closed page is noticed by the other side; a dead network is not.
 close(){if(!this.open)return;this.open=false;this.say("close");if(reaches(this.device,this.other.device)&&this.other.open){this.other.open=false;this.other.say("close");}}
}
/** Like the real service: an id in use is refused, or with the right pass taken over without saying so. */
class Peer extends Emitter{
 id:string;pass:string;open=false;destroyed=false;disconnected=false;links:Connection[]=[];
 constructor(id="guest-"+anonymous++,pass=""){super();this.id=id;this.pass=pass;setTimeout(()=>this.register(),2);}
 register(){if(this.destroyed)return;if(!this.device.online)return this.fail("network");const now=service.get(this.id);
  if(now&&now.pass!==this.pass)return this.fail("unavailable-id");service.set(this.id,this);if(now&&now!==this)return;
  this.disconnected=false;this.open=true;current.run(this.device,()=>this.emit("open",this.id));}
 fail(type:string){this.destroy();this.say("error",Object.assign(new Error(type),{type}));}
 connect(id:string){
  const near=new Connection();this.links.push(near);
  setTimeout(()=>{const host=service.get(id);if(!this.device.online)return;if(!host){this.say("error",Object.assign(new Error("missing"),{type:"peer-unavailable"}));return;}
   if(!reaches(this.device,host.device)||host.destroyed)return;
   current.run(host.device,()=>{const far=new Connection();near.other=far;far.other=near;host.links.push(far);host.emit("connection",far);setTimeout(()=>{far.open=near.open=true;far.say("open");near.say("open");},1);});},2);
  return near;
 }
 disconnect(){if(this.disconnected)return;this.disconnected=true;this.open=false;if(this.device.online&&service.get(this.id)===this)service.delete(this.id);this.say("disconnected");}
 reconnect(){this.disconnected=false;setTimeout(()=>this.device.online?this.register():this.disconnect(),2);}
 destroy(){if(this.destroyed)return;this.disconnect();for(const link of this.links)link.close();this.destroyed=true;this.say("close");}
}
const factory=(async(id?:string,pass?:string)=>new Peer(id,pass)) as never;
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const until=async(test:()=>boolean,label:string,seconds=20)=>{for(let i=0;i<seconds*20;i++){if(test())return;await pause(50);}assert.fail("Timed out: "+label);};
console.warn=()=>{};

class Player{
 device:Device;entry!:Entry;client!:RoomClient;view!:PublicState;hosts:boolean[]=[];details:string[]=[];ended="";timer:ReturnType<typeof setInterval>|undefined;
 constructor(name:string){this.device={name,store:new Map(),online:true};}
 on<T>(work:()=>T){return current.run(this.device,work);}
 get link(){return this.entry.link;}get code(){return this.entry.session.code;}
 follow(entry:Entry){this.on(()=>{this.entry=entry;this.view=entry.state??this.view;
  const c=this.client=new RoomClient(entry.session,entry.state,{state:s=>{this.view=s;},connection:(_v,d)=>this.details.push(d),busy(){},error(){},ended:m=>{this.ended=m;}},r=>entry.link.send(r));
  entry.link.events={changed:r=>c.notify(r),closed:()=>c.observer.ended?.("closed"),reachable(){},moved:mine=>{this.hosts.push(mine);void c.synchronize();}};
  void c.synchronize();this.timer=setInterval(()=>void c.synchronize(),500);});return this;}
 async create(){return this.follow(await this.on(()=>createRoom(this.device.name,factory)));}
 async join(code:string){return this.follow(await this.on(()=>joinRoom(code,this.device.name,newToken(),null,new SeatLink(code,factory))));}
 /** Closes the page; what was saved stays. */
 closePage(){clearInterval(this.timer);this.on(()=>{this.client.stop();this.link.close();});}
 /** The page dies without a word: no messages, no goodbye. */
 crash(){this.device.online=false;clearInterval(this.timer);this.on(()=>{this.client.stop();clearInterval(this.link.watch);this.link.stopped=true;const inner=this.link.inner as HostLink;inner.stopped=true;clearInterval(inner.watch);});}
 reopen(){this.device.online=true;return this.follow({session:this.entry.session,state:null as never,link:this.on(()=>new SeatLink(this.code,factory))});}
 act(type:string,data:object={}){return this.on(()=>this.client.action(type,data));}
 /** Keeps trying as a player would. A move whose answer was lost is confirmed by itself, so it is not sent again. */
 async say(text:string){for(let i=0;i<300;i++){if(!this.client.pending&&(count(this,text)||await this.act("chat",{text})))return;await pause(100);}assert.fail(this.device.name+" could not say "+text+" "+JSON.stringify([this.client.connection,this.client.pending?.type,this.client.locked,this.client.reading,this.details.slice(-3),this.hosts,this.link.choosing,(this.link.inner as GuestLink).silentSince,!!(this.link.inner as GuestLink).connecting,this.ended]));}
}
async function table(...names:string[]){const [host,...guests]=names.map(n=>new Player(n));await host.create();for(const g of guests)await g.join(host.code);await until(()=>host.view.players.length===names.length,"all seated");return [host,...guests];}
const count=(p:Player,text:string)=>p.view.log.filter(l=>l.text===text).length;
const hostsOf=(all:Player[])=>all.filter(p=>!p.link.stopped&&p.link.hosting).map(p=>p.device.name);
/** Whoever takes over. The first in line usually does, but if the others notice first they may gather round the next. Never two. */
const heir=async(left:Player[])=>{await until(()=>hostsOf(left).length>0,"someone hosts",45);assert.equal(hostsOf(left).length,1);return left.find(p=>p.link.hosting)!;};
const start=async(all:Player[])=>{assert.ok(await all[0].act("start"));await until(()=>all.every(p=>p.view.status==="playing"),"started");};

const scenarios:Record<string,()=>Promise<void>>={
 async "host leaves on purpose"(){
  const all=await table("Ann","Ben","Cy","Di"),[ann,ben,cy,di]=all;await start(all);await di.say("Before");
  const boards=JSON.stringify(ann.view.board),hands=new Map([ben,cy,di].map(p=>[p,JSON.stringify(p.view.players.find(x=>x.id===p.view.me)!.resources)])),at=Date.now();
  clearInterval(ann.timer);assert.ok(ann.on(()=>ann.link.handOver()));ann.client.stop();
  await until(()=>ben.link.hosting,"Ben hosts");await Promise.all([cy.say("To the new host"),di.say("Me too")]);assert.ok(Date.now()-at<9000,"took "+(Date.now()-at));
  await until(()=>[ben,cy,di].every(p=>count(p,"To the new host")===1&&count(p,"Me too")===1&&count(p,"Before")===1),"all in step");
  assert.deepEqual(hostsOf([ben,cy,di]),["Ben"]);assert.equal(count(cy,"Ben now hosts the game."),1);
  for(const [p,hand] of hands){assert.equal(JSON.stringify(p.view.board),boards);assert.equal(JSON.stringify(p.view.players.find(x=>x.id===p.view.me)!.resources),hand);}
  assert.equal(cy.view.players.find(p=>p.name==="Ann")!.connected,false,"Ann is shown as gone");assert.equal(count(cy,"Ben is now room owner."),0);
  // The old host comes back with the same page address and finds their seat at the new host's table.
  assert.equal(ann.on(()=>savedRoom(ann.code)),null);await pause(6000);ann.reopen();await ann.say("I am back");assert.ok(!ann.link.hosting);
  await until(()=>count(ben,"I am back")===1,"Ann is a player again");
  // Someone new can still find the room by its code, to watch.
  const eve=new Player("Eve");eve.follow(await eve.on(()=>joinRoom(ann.code,"Eve",newToken(),null,new SeatLink(ann.code,factory),true)));assert.equal(eve.view.status,"playing");
 },
 async "host vanishes, then the next one too"(){
  const all=await table("Ann","Ben","Cy","Di","Ed"),[ann,ben,cy,di,ed]=all;await start(all);const at=Date.now();
  ann.crash();const second=await heir([ben,cy,di,ed]),rest=[ben,cy,di,ed].filter(p=>p!==second);assert.ok(Date.now()-at>19_000,"Not before 20 seconds");
  await rest[0].say("Round two");await until(()=>rest.every(p=>count(p,"Round two")===1),"in step");
  // Ann is still counted, so three of the five are needed and three are left.
  second.crash();const third=await heir(rest);await rest.filter(p=>p!==third)[1].say("Round three");await until(()=>rest.every(p=>count(p,"Round three")===1&&count(p,"Round two")===1),"in step again");
  assert.deepEqual(hostsOf(rest),[third.device.name]);
  // Both old hosts return with their old saves. Neither splits the game.
  ann.reopen();second.reopen();await Promise.all([ann.say("First again"),second.say("Second again")]);
  await until(()=>all.every(p=>count(p,"First again")===1&&count(p,"Second again")===1&&count(p,"Round three")===1),"everyone together");
  assert.deepEqual(hostsOf(all),[third.device.name]);
 },
 async "first in line notices last"(){
  const all=await table("Ann","Ben","Cy","Di"),[ann,...left]=all;await start(all);
  for(const p of left){clearInterval(p.link.watch);const wait=p===left[0]?20_500:20_000;
   p.link.watch=p.on(()=>setInterval(()=>{const {inner}=p.link;if(inner instanceof GuestLink&&inner.silentSince!==null&&Date.now()-inner.silentSince>wait)void (p.link as unknown as {chooseHost(guest:GuestLink):Promise<void>}).chooseHost(inner);},20));}
  ann.crash();const next=await heir(left);await left.find(p=>p!==next)!.say("Carrying on");await until(()=>left.every(p=>count(p,"Carrying on")===1),"in step");
  assert.deepEqual(hostsOf(left),[next.device.name]);
 },
 async "host cut off keeps playing alone, then returns"(){
  const all=await table("Ann","Ben","Cy","Di"),[ann,ben,cy,di]=all;await start(all);
  ann.device.online=false;const next=await heir([ben,cy,di]);await [ben,cy].find(p=>p!==next)!.say("Without Ann");
  assert.ok(ann.link.hosting);ann.device.online=true;ann.on(()=>ann.link.check(true));
  await until(()=>!ann.link.hosting,"Ann steps down",50);await ann.say("Hello again");await until(()=>all.every(p=>count(p,"Without Ann")===1&&count(p,"Hello again")===1),"one game");
  assert.deepEqual(hostsOf(all),[next.device.name]);
 },
 async "one player's bad connection changes nothing"(){
  const all=await table("Ann","Ben","Cy","Di"),[ann,ben,cy]=all;await start(all);
  blocked.set(ann.device,ben.device);await pause(32_000);assert.deepEqual(hostsOf(all),["Ann"]);await cy.say("Still Ann's");
  blocked.delete(ann.device);await ben.say("Back in");await until(()=>count(cy,"Back in")===1&&count(ben,"Still Ann's")===1,"Ben catches up");assert.deepEqual(hostsOf(all),["Ann"]);
 },
 async "a short drop or a reload keeps the host"(){
  const all=await table("Ann","Ben","Cy"),[ann,ben,cy]=all;await start(all);
  ann.closePage();await pause(6000);ann.reopen();await ben.say("Same host");await until(()=>[ann,cy].every(p=>count(p,"Same host")===1),"in step");assert.deepEqual(hostsOf(all),["Ann"]);
 },
 async "two players: wait for a lost host, carry on after a goodbye"(){
  const [ann,ben]=await table("Ann","Ben");await start([ann,ben]);
  ann.crash();await pause(27_000);assert.ok(!ben.link.hosting,"One of two is no majority");
  ann.reopen();await ben.say("Welcome back");assert.ok(ann.link.hosting);
  clearInterval(ann.timer);ann.on(()=>ann.link.handOver());await until(()=>ben.link.hosting,"Ben hosts");await ben.say("Mine now");
  ann.reopen();await ann.say("Guest now");await until(()=>count(ben,"Guest now")===1,"together");
 },
 async "first in line can't be reached by the others"(){
  const all=await table("Ann","Ben","Cy","Di"),[ann,ben,cy,di]=all;await start(all);
  blocked.set(ben.device,di.device);ann.crash();await until(()=>cy.link.hosting,"Cy hosts instead",70);await di.say("Through Cy");await until(()=>count(all[1],"Through Cy")===1,"all linked");
  assert.deepEqual(hostsOf(all),["Cy"]);blocked.delete(ben.device);
 },
 async "leaving the lobby passes it on"(){
  const all=await table("Ann","Ben","Cy"),[ann,ben,cy]=all;
  clearInterval(ann.timer);ann.on(()=>ann.link.handOver());await until(()=>ben.link.hosting,"Ben hosts the lobby");
  await until(()=>cy.view.players.length===2&&cy.view.ownerId===ben.view.me,"Ben owns the room");assert.ok(await ben.act("start"));await until(()=>cy.view.status==="playing","started");
  const alone=await table("Solo");assert.equal(alone[0].on(()=>alone[0].link.handOver()),false,"Nobody to hand over to");
 },
 async "everyone reloads after the host is gone for good"(){
  const all=await table("Ann","Ben","Cy","Di"),[ann,ben,cy,di]=all;await start(all);await cy.say("Remember this");await pause(200);
  ann.crash();for(const p of [ben,cy,di])p.closePage();assert.ok(cy.on(()=>storedBackup(cy.code)));await pause(500);for(const p of [ben,cy,di])p.reopen();
  await until(()=>hostsOf([ben,cy,di]).length===1,"someone hosts",60);await di.say("From the copies");await until(()=>[ben,cy].every(p=>count(p,"From the copies")===1&&count(p,"Remember this")===1),"restored");
 },
};
// Each scenario waits out real timeouts, so they run side by side.
const only=process.argv[2],failed:string[]=[];
await Promise.all(Object.entries(scenarios).filter(([name])=>!only||name.includes(only)).map(async([name,run])=>{const at=Date.now();try{await run();console.log("ok "+name+" ("+((Date.now()-at)/1000).toFixed(0)+"s)");}catch(e){failed.push(name);console.log("FAIL "+name+": "+(e as Error).message+"\n"+(e as Error).stack?.split("\n").filter(l=>l.includes("takeover.test")).slice(0,3).join("\n"));}}));
if(failed.length)process.exit(1);
console.log("Takeover checks passed: "+Object.keys(scenarios).length+" ways of losing a host.");
process.exit(0);
