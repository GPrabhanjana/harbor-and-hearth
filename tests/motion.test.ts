import assert from "node:assert/strict";
import {applyAction,createPlayer,createRoom,legalCityVertices,legalRoadEdges,legalSettlementVertices,publicState,startGame,validateSettings,RESOURCES,type GameState,type PublicState} from "../lib/game.ts";
import {DICE_MS,FLIGHT_MAX_MS,FLIGHT_MIN_MS,arriving,flightDuration,movesBetween,type Flight} from "../lib/motion.ts";

const pick=<T,>(items:T[])=>items[Math.floor(Math.random()*items.length)];
/** Cards shown leaving and arriving must add up to exactly what the rules changed. */
function agrees(prev:PublicState,next:PublicState,flights:Flight[],why:string){
  const net=Object.fromEntries(next.players.map(p=>[p.id,0]));
  const bank={lumber:0,brick:0,grain:0,wool:0,ore:0} as Record<string,number>;
  for(const f of flights){
    assert(f.count>0,why);if(f.card==="progress")continue;
    if(f.from.at==="player")net[f.from.id]-=f.count;if(f.to.at==="player")net[f.to.id]+=f.count;
    if(f.from.at==="bank"||f.from.at==="tile")bank[f.card]-=f.count;if(f.to.at==="bank")bank[f.card]+=f.count;
  }
  for(const p of next.players)assert.equal(net[p.id],p.resourceCount-prev.players.find(old=>old.id===p.id)!.resourceCount,why+": "+p.name);
  for(const r of RESOURCES)assert.equal(bank[r],next.bank[r]-prev.bank[r],why+": bank "+r);
}
const seen:Record<string,number>={};
let revision=1;
for(let round=0;round<6;round++){
  const s:GameState=createRoom("MOT"+round,"Ann","a","ta",validateSettings({mapSize:"standard",targetPoints:15}));
  s.players.push(createPlayer("b","tb","Ben",1),createPlayer("c","tc","Cy",2));startGame(s,"a");
  const act=(actor:string,type:string,data:any={})=>{
    const views=["a","b","c"].map(id=>publicState(s,id,revision));
    applyAction(s,actor,type,data);revision++;
    ["a","b","c"].forEach((id,i)=>{
      const next=publicState(s,id,revision),moves=movesBetween(views[i],next);
      agrees(views[i],next,moves.flights,type);
      if(type.startsWith("build"))assert.deepEqual(moves.fresh,[data.vertex||data.edge],"The new piece is the one that lands");
      assert.equal(moves.rolled,type==="roll");
      if(type==="roll")for(const f of moves.flights)assert(f.from.at==="tile"&&moves.tiles.includes(f.from.id),"Harvest leaves a tile that lit up");
      // A stolen card's face is only for the two players involved.
      if(type==="moveRobber")for(const f of moves.flights)assert.equal(f.card==="hidden",!(f.from.at==="player"&&f.from.id===id||f.to.at==="player"&&f.to.id===id));
      const mine=arriving(moves.flights,id);for(const r of RESOURCES)assert(mine[r]<=next.players.find(p=>p.id===id)!.resources[r],"Never hold back more than the hand contains");
      if(moves.flights.length)seen[type]=(seen[type]||0)+1;
    });
    assert.deepEqual(movesBetween(publicState(s,"a",revision),publicState(s,"a",revision)).flights,[],"A repeated update moves nothing");
  };
  for(let step=0;step<700&&s.status==="playing";step++){
    const p=s.players[s.turnIndex],id=p.id;
    const owing=Object.keys(s.pendingDiscards||{})[0];
    if(owing){
      const who=s.players.find(x=>x.id===owing)!,cards:any={};let left=s.pendingDiscards![owing];
      for(const r of RESOURCES){const n=Math.min(left,who.resources[r]);cards[r]=n;left-=n;}
      act(owing,"discard",{cards});continue;
    }
    if(s.stage==="setup"){if(s.setupPending==="settlement")act(id,"buildSettlement",{vertex:pick(legalSettlementVertices(s,id))});else act(id,"buildRoad",{edge:pick(legalRoadEdges(s,id))});continue;}
    if(s.mustMoveRobber){
      const tile=pick(s.board!.tiles.filter(t=>t.id!==s.robberTile));
      const victims=[...new Set(s.buildings.filter(b=>tile.vertices.includes(b.vertex)&&b.owner!==id&&RESOURCES.some(r=>s.players.find(x=>x.id===b.owner)!.resources[r])).map(b=>b.owner))];
      act(id,"moveRobber",{tile:tile.id,victim:pick(victims)});continue;
    }
    if(s.freeRoads){act(id,"buildRoad",{edge:pick(legalRoadEdges(s,id))});continue;}
    if(s.stage==="roll"){act(id,"roll");continue;}
    const has=(cost:any)=>RESOURCES.every(r=>p.resources[r]>=(cost[r]||0)),rich=RESOURCES.find(r=>p.resources[r]>=4);
    const ready=p.devCards.filter(c=>p.devCards.filter(x=>x===c).length>(p.newDevCards||[]).filter(x=>x===c).length);
    const other=s.players.find(x=>x.id!==id&&RESOURCES.some(r=>x.resources[r]))!;
    const roll=Math.random();
    if(ready.length&&!p.playedDev&&roll<.6){const card=pick(ready);if(card!=="road_building"||legalRoadEdges(s,id).length){const a=RESOURCES.find(r=>s.bank[r]>1)!;act(id,"playDev",{card,a,b:a,resource:pick(RESOURCES)});continue;}}
    if(has({grain:2,ore:3})&&legalCityVertices(s,id).length&&p.citiesLeft){act(id,"buildCity",{vertex:pick(legalCityVertices(s,id))});continue;}
    if(has({lumber:1,brick:1,grain:1,wool:1})&&legalSettlementVertices(s,id,false).length){act(id,"buildSettlement",{vertex:pick(legalSettlementVertices(s,id,false))});continue;}
    if(has({grain:1,wool:1,ore:1})&&s.devDeck.length&&roll<.8){act(id,"buyDev");continue;}
    if(rich&&s.bank[RESOURCES.find(r=>r!==rich)!]){act(id,"bankTrade",{give:rich,receive:RESOURCES.find(r=>r!==rich)});continue;}
    if(roll<.5&&other){
      const give=RESOURCES.find(r=>p.resources[r]),receive=RESOURCES.find(r=>r!==give&&other.resources[r]);
      if(give&&receive){act(id,"offerTrade",{give:{[give]:1},receive:{[receive]:1}});act(other.id,"acceptTrade",{offer:s.offers.at(-1)!.id});act(id,"confirmTrade",{offer:s.offers.at(-1)!.id,player:other.id});
        // The other way round: they ask on this turn, and one yes settles it.
        const back=RESOURCES.find(r=>s.players.find(x=>x.id===other.id)!.resources[r]),want=RESOURCES.find(r=>r!==back&&s.players.find(x=>x.id===id)!.resources[r]);
        if(back&&want){act(other.id,"offerTrade",{give:{[back]:1},receive:{[want]:1}});act(id,"acceptTrade",{offer:s.offers.at(-1)!.id});}continue;}
    }
    if(has({lumber:1,brick:1})&&legalRoadEdges(s,id).length&&p.roadsLeft&&roll<.9){act(id,"buildRoad",{edge:pick(legalRoadEdges(s,id))});continue;}
    act(id,"endTurn");
  }
}
for(const type of ["roll","buildSettlement","buildRoad","buyDev","bankTrade","acceptTrade","confirmTrade","moveRobber","discard"])assert(seen[type],"Never exercised: "+type);
for(const d of [0,50,400,900,5000])assert(flightDuration(d)>=FLIGHT_MIN_MS&&flightDuration(d)<=FLIGHT_MAX_MS);
assert(flightDuration(600)>flightDuration(100)&&DICE_MS<=700);
console.log("Motion passed: every flight matched the rules in 6 random games, from all seats:",JSON.stringify(seen));
