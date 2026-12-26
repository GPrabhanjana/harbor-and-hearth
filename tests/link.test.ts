import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {createRoom,GuestLink,HostLink,joinRoom,LinkError,newToken,openLink,savedRoom} from "../lib/room-link.ts";
import {RoomClient} from "../lib/room-client.ts";
import type {PublicState} from "../lib/game.ts";

// A stand-in for PeerJS and its service: same events, delivered later and as copies.
const store=new Map<string,string>();
globalThis.localStorage=new Proxy({getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>void store.set(k,v),removeItem:(k:string)=>void store.delete(k)},{ownKeys:()=>[...store.keys()],getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}) as unknown as Storage;
const service=new Map<string,FakePeer>();let online=true,muted=false,anonymous=0;
const soon=(work:()=>void)=>setTimeout(work,1);
class FakeConnection extends EventEmitter{
 open=false;other!:FakeConnection;
 send(data:string){assert.equal(typeof data,"string");if(this.open&&!muted)soon(()=>this.other.open&&this.other.emit("data",data));}
 close(){for(const side of [this,this.other])if(side.open){side.open=false;soon(()=>side.emit("close"));}}
}
class FakePeer extends EventEmitter{
 id:string;destroyed=false;disconnected=false;links:FakeConnection[]=[];
 constructor(id="guest-"+anonymous++){super();this.id=id;soon(()=>this.register());}
 register(){if(this.destroyed)return;if(!online)return this.fail("network");if(service.has(this.id))return this.fail("unavailable-id");service.set(this.id,this);this.disconnected=false;this.emit("open",this.id);}
 fail(type:string){this.destroy();this.emit("error",Object.assign(new Error(type),{type}));}
 connect(id:string){
  const near=new FakeConnection(),far=new FakeConnection();near.other=far;far.other=near;this.links.push(near);
  soon(()=>{const host=service.get(id);if(!host){this.emit("error",Object.assign(new Error("missing"),{type:"peer-unavailable"}));return;}
   host.links.push(far);host.emit("connection",far);soon(()=>{far.open=near.open=true;far.emit("open");near.emit("open");});});
  return near;
 }
 disconnect(){if(this.disconnected)return;this.disconnected=true;if(service.get(this.id)===this)service.delete(this.id);this.emit("disconnected");}
 reconnect(){this.disconnected=false;soon(()=>online?this.register():this.disconnect());}
 destroy(){if(this.destroyed)return;this.disconnect();for(const link of this.links)link.close();this.destroyed=true;this.emit("close");}
}
const factory=(async(id?:string)=>new FakePeer(id)) as never;
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const until=async(test:()=>boolean,label:string)=>{for(let i=0;i<900;i++){if(test())return;await pause(10);}assert.fail("Timed out: "+label);};
const warn=console.warn;console.warn=()=>{};

const host=await createRoom("Host",factory),code=host.session.code;
assert.ok(host.link instanceof HostLink);assert.equal(savedRoom(code)!.state.players.length,1);
const key=newToken(),guest=await joinRoom(code,"Guest",key,null,new GuestLink(code,factory));
assert.equal(guest.state.players.length,2);assert.equal(guest.state.me,guest.session.playerId);
// Both clients follow each other's changes straight away, without waiting for the next check.
const views=new Map<string,PublicState>(),details:string[]=[],ended:string[]=[];
const follow=(entry:typeof host,label:string)=>{const c=new RoomClient(entry.session,entry.state,{state:s=>views.set(label,s),connection:(_v,d)=>details.push(d),busy(){},error(){},ended:m=>ended.push(label+": "+m)},request=>entry.link.send(request));entry.link.events={changed:r=>c.notify(r),closed:()=>c.observer.ended?.("closed"),reachable(){}};return c;};
const h=follow(host,"host"),g=follow(guest,"guest");await h.synchronize();await g.synchronize();
assert.equal(await g.action("chat",{text:"Hello host"}),true);
await until(()=>!!views.get("host")?.log.some(item=>item.text==="Hello host"),"host sees chat");
assert.equal(await h.action("chat",{text:"Hello guest"}),true);
await until(()=>!!views.get("guest")?.log.some(item=>item.text==="Hello guest"),"guest sees chat");
assert.ok(!JSON.stringify([...views.values()]).includes(host.session.token),"The host's key never reaches players");
// Losing the matchmaking service does not interrupt a game, and the room comes back once it returns.
online=false;(host.link as HostLink).peer!.disconnect();
assert.equal(await g.action("chat",{text:"Still playing"}),true);
await assert.rejects(joinRoom(code,"Late",newToken(),null,new GuestLink(code,factory)),LinkError);
online=true;await until(()=>service.has("harbor-hearth-v1-"+code),"room reachable again");
// The host reloads: same room, same seats, and the guest's unfinished move is applied once.
muted=true;const moving=g.action("chat",{text:"Exactly once"});await pause(5);
h.stop();host.link.close();muted=false;assert.equal(await moving,false);assert.ok(g.pending);
await until(()=>!service.has("harbor-hearth-v1-"+code),"old tab gone");
await g.synchronize();assert.ok(details.includes("The host's game isn't open right now"));
const reopened=openLink(code) as HostLink;assert.ok(reopened.hosting);reopened.factory=factory;
assert.equal((await reopened.send({token:host.session.token})).status,200);
await until(()=>service.has("harbor-hearth-v1-"+code),"room reopened");
await g.synchronize();assert.equal(g.pending,null);await g.synchronize();
assert.equal(savedRoom(code)!.state.log.filter(item=>item.text==="Exactly once").length,1);
assert.equal((await joinRoom(code,"Guest",newToken(),guest.session,new GuestLink(code,factory))).session.playerId,guest.session.playerId,"A saved seat is taken back");
assert.equal(savedRoom(code)!.state.players.length,2);
// Junk closes only the connection that sent it.
const rude=new GuestLink(code,factory);await rude.send({token:"nobody"});rude.connection!.send("x".repeat(5000) as never);
await until(()=>!rude.connection,"rude guest dropped");await g.synchronize();assert.equal(g.connection,"connected");
// A code that is already hosted elsewhere is never taken over.
await assert.rejects(new HostLink(code,factory).create("Impostor",{}));assert.ok(service.has("harbor-hearth-v1-"+code));
// Ending the room tells everyone and forgets it; an unknown code is explained.
reopened.close(true);await until(()=>ended.length>0,"guest told");assert.deepEqual(ended,["guest: closed"]);assert.equal(savedRoom(code),null);
g.stop();guest.link.close();await pause(600);
await assert.rejects(joinRoom(code,"Nobody home",newToken(),null,new GuestLink(code,factory)),/isn't open/);
// Rooms unopened for 30 days are cleared when a new one is made.
store.set("harbor-host-OLDONE",JSON.stringify({...JSON.parse(JSON.stringify({state:{},revision:1,hostId:"x"})),savedAt:Date.now()-31*86_400_000}));
(await createRoom("Host",factory)).link.close(true);assert.equal(savedRoom("OLDONE"),null);
online=false;await assert.rejects(createRoom("Host",factory),/internet connection/);
console.warn=warn;
console.log("Link checks passed: joining, instant updates, service outages, host reloads, single delivery, saved seats, junk, closed rooms and cleanup.");
process.exit(0);
