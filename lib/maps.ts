import type {Board,Vertex,Edge,Tile,Terrain,Resource,MapSize,MapShape,MapStyle} from "./game";
export const MAP_SIZES:Record<MapSize,{label:string;tiles:number;players:number;ports:number}>={
 compact:{label:"Cove",tiles:19,players:3,ports:9},
 standard:{label:"Island",tiles:24,players:4,ports:10},
 expanded:{label:"Province",tiles:30,players:5,ports:11},
 large:{label:"Realm",tiles:37,players:6,ports:13},
 vast:{label:"Dominion",tiles:44,players:7,ports:15},
 grand:{label:"Grand",tiles:52,players:8,ports:17}
};
export const MAP_SHAPES:Record<MapShape,{label:string;description:string}>={
 classic:{label:"Mainland",description:"Open interior. Flexible routes and room to compete."},
 lagoon:{label:"Lagoon",description:"An inland sea. Race around the ring; ports face the ocean."},
 crescent:{label:"Crescent Bay",description:"A deep open bay. Long coastal routes around a broad headland."},
 twin:{label:"Twin Shores",description:"Two broad regions joined by a land corridor. Compete for the crossing."},
 crossroads:{label:"Three Capes",description:"Three branching peninsulas. Choose a coast or contest the center."},
 frontier:{label:"Desert Frontier",description:"A desert belt divides fertile regions. Roads cross it; no extra rules."}
};
export const MAP_SIZE_KEYS=Object.keys(MAP_SIZES) as MapSize[];
export const MAP_SHAPE_KEYS=Object.keys(MAP_SHAPES) as MapShape[];
export function recommendMap(players:number):MapSize{return MAP_SIZE_KEYS[Math.max(0,Math.min(5,Math.ceil(players)-3))];}
export function resourceSupply(players:number){return 19+5*Math.ceil(Math.max(0,players-4)/2);}
export function scaledProgressDeck(players:number):string[]{const extra=Math.ceil(Math.max(0,players-4)/2);return [...Array(14+6*extra).fill("knight"),...Array(5).fill("victory"),...Array(2+extra).fill("road_building"),...Array(2+extra).fill("plenty"),...Array(2+extra).fill("monopoly")];}
const resources:Resource[]=["lumber","brick","grain","wool","ore"];
const dirs=[[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
type Coord={q:number;r:number};
const key=(c:Coord)=>c.q+","+c.r;
const distance=(a:Coord,b:Coord)=>Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r),Math.abs(a.q+a.r-b.q-b.r));
function rng(seed:string){let h=2166136261;for(const c of seed)h=Math.imul(h^c.charCodeAt(0),16777619);return()=>{h+=0x6D2B79F5;let t=Math.imul(h^h>>>15,1|h);t^=t+Math.imul(t^t>>>7,61|t);return ((t^t>>>14)>>>0)/4294967296;};}
function shuffled<T>(values:T[],random:()=>number){const a=[...values];for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function apportion<T>(values:T[],weights:number[],count:number):T[]{
 const sum=weights.reduce((a,b)=>a+b,0),counts=weights.map(w=>Math.floor(count*w/sum));
 const order=values.map((_,i)=>i).sort((a,b)=>(count*weights[b]/sum-counts[b])-(count*weights[a]/sum-counts[a])||a-b);
 for(let n=counts.reduce((a,b)=>a+b,0),i=0;n<count;n++,i++)counts[order[i]]++;
 return values.flatMap((v,i)=>Array(counts[i]).fill(v));
}
/** Connected silhouettes in axial coordinates; missing cells are water, never unreachable land. */
export function mapCoordinates(size:MapSize,shape:MapShape):Coord[]{
 const n=MAP_SIZES[size].tiles,scale=Math.sqrt(n/19),holes=new Set<string>();
 if(shape==="lagoon"){
  const removed=n>=44?[{q:0,r:0},...dirs.map(([q,r])=>({q,r}))]:[{q:0,r:0},{q:1,r:0},{q:0,r:1}];
  removed.forEach(c=>holes.add(key(c)));
 }
 const score=(c:Coord)=>{
  const x=c.q+c.r/2,y=c.r*Math.sqrt(3)/2,r=Math.hypot(x,y);
  if(shape==="twin"){const d=1.65*scale;return Math.min(Math.hypot(x-d,y),Math.hypot(x+d,y))+(Math.abs(x)<.6&&Math.abs(c.r)<=1?.1:0);}
  if(shape==="crossroads"){const d=1.45*scale;return Math.min(...[0,2*Math.PI/3,4*Math.PI/3].map(a=>Math.hypot(x-d*Math.cos(a),y-d*Math.sin(a))));}
  if(shape==="crescent")return Math.hypot(x+.7*scale,y);
  if(shape==="frontier")return Math.hypot(x/1.35,y*1.1);
  return r;
 };
 const allowed=(c:Coord)=>!holes.has(key(c))&&!(shape==="crescent"&&c.q+c.r/2>.25&&Math.abs(c.r)<Math.max(1,Math.round(scale)));
 const candidates:Coord[]=[];for(let q=-12;q<=12;q++)for(let r=-12;r<=12;r++)if(allowed({q,r}))candidates.push({q,r});
 candidates.sort((a,b)=>score(a)-score(b)||Math.atan2(a.r,a.q)-Math.atan2(b.r,b.q));
 const picked:Coord[]=[shape==="lagoon"?candidates[0]:{q:0,r:0}],used=new Set(picked.map(key));
 while(picked.length<n){
  const next=candidates.find(c=>!used.has(key(c))&&dirs.some(([dq,dr])=>used.has(key({q:c.q+dq,r:c.r+dr}))))!;
  if(!next)throw new Error("Cannot connect map");picked.push(next);used.add(key(next));
 }
 // Replace dangling one-tile tips with broad, two-neighbor shoreline cells.
 for(let pass=0;pass<n;pass++){
  const leaf=picked.find(c=>picked.filter(u=>distance(c,u)===1).length<2);if(!leaf)break;
  picked.splice(picked.indexOf(leaf),1);used.delete(key(leaf));
  const replacement=candidates.find(c=>!used.has(key(c))&&picked.filter(u=>distance(c,u)===1).length>=2);
  if(!replacement)throw new Error("Cannot widen shoreline");picked.push(replacement);used.add(key(replacement));
 }
 return picked.sort((a,b)=>a.r-b.r||a.q-b.q);
}
function geometry(size:MapSize,shape:MapShape):Board{
 const hex=58,coords=mapCoordinates(size,shape),vertexMap=new Map<string,Vertex>(),edgeMap=new Map<string,Edge>();
 const tiles:Tile[]=coords.map((c,i)=>{
  const x=hex*Math.sqrt(3)*(c.q+c.r/2),y=hex*1.5*c.r,vertices:string[]=[];
  for(let k=0;k<6;k++){
   const a=Math.PI/180*(30+60*k),vx=Math.round((x+hex*Math.cos(a))*100)/100,vy=Math.round((y+hex*Math.sin(a))*100)/100,id="v"+Math.round(vx*10)+"_"+Math.round(vy*10);
   vertices.push(id);if(!vertexMap.has(id))vertexMap.set(id,{id,x:vx,y:vy,edges:[],tiles:[]});vertexMap.get(id)!.tiles.push("t"+i);
  }
  for(let k=0;k<6;k++){const pair=[vertices[k],vertices[(k+1)%6]].sort(),id="e"+pair[0]+"-"+pair[1];if(!edgeMap.has(id))edgeMap.set(id,{id,a:pair[0],b:pair[1]});}
  return {id:"t"+i,...c,x,y,vertices,terrain:"desert",number:null};
 });
 for(const e of edgeMap.values()){vertexMap.get(e.a)!.edges.push(e.id);vertexMap.get(e.b)!.edges.push(e.id);}
 return {tiles,vertices:[...vertexMap.values()],edges:[...edgeMap.values()],ports:[],width:0,height:0};
}
export function oceanCells(board:Board):Set<string>{
 const land=new Set(board.tiles.map(key)),ocean=new Set<string>(),queue:Coord[]=[{q:-14,r:-14}];ocean.add(key(queue[0]));
 for(let i=0;i<queue.length;i++)for(const[dq,dr]of dirs){
  const c={q:queue[i].q+dq,r:queue[i].r+dr},k=key(c);
  if(Math.abs(c.q)>14||Math.abs(c.r)>14||land.has(k)||ocean.has(k))continue;ocean.add(k);queue.push(c);
 }
 return ocean;
}
export function oceanEdges(board:Board):Edge[]{
 const ocean=oceanCells(board),vertices=new Map(board.vertices.map(v=>[v.id,v]));
 return board.edges.filter(e=>{
  const a=vertices.get(e.a)!,b=vertices.get(e.b)!,common=a.tiles.filter(id=>b.tiles.includes(id));if(common.length!==1)return false;
  const land=board.tiles.find(t=>t.id===common[0])!;
  const tx=a.x+b.x-land.x,ty=a.y+b.y-land.y;
  const neighbor=dirs.map(([q,r])=>({q:land.q+q,r:land.r+r,x:land.x+58*Math.sqrt(3)*(q+r/2),y:land.y+87*r})).sort((a,b)=>Math.hypot(a.x-tx,a.y-ty)-Math.hypot(b.x-tx,b.y-ty))[0];
  return ocean.has(key(neighbor));
 });
}
function addPorts(board:Board,size:MapSize,random:()=>number){
 const coast=shuffled(oceanEdges(board),random),vertices=new Map(board.vertices.map(v=>[v.id,v])),chosen:Edge[]=[],used=new Set<string>(),n=MAP_SIZES[size].ports;
 const mid=(e:Edge)=>({x:(vertices.get(e.a)!.x+vertices.get(e.b)!.x)/2,y:(vertices.get(e.a)!.y+vertices.get(e.b)!.y)/2});
 while(chosen.length<n){
  const eligible=coast.filter(e=>!used.has(e.a)&&!used.has(e.b));
  eligible.sort((a,b)=>{const separation=(e:Edge)=>chosen.length?Math.min(...chosen.map(c=>Math.hypot(mid(e).x-mid(c).x,mid(e).y-mid(c).y))):0;return separation(b)-separation(a);});
  const e=eligible[0];if(!e)throw new Error("Not enough harbor access points");chosen.push(e);used.add(e.a);used.add(e.b);
 }
 const specific=Math.round(n*.56),order=shuffled(resources,random),kinds:(Resource|"any")[]=shuffled([...Array.from({length:specific},(_,i)=>order[i%5]),...Array(n-specific).fill("any")],random);
 board.ports=chosen.map((e,i)=>({edge:e.id,kind:kinds[i]}));
}
export function foundingCapacity(board: Board, occupied: string[] = []): number {
  const neighbors = new Map(board.vertices.map(v => [v.id, [] as string[]]));
  for (const edge of board.edges) { neighbors.get(edge.a)!.push(edge.b); neighbors.get(edge.b)!.push(edge.a); }
  const blocked = new Set(occupied);
  for (const id of occupied) for (const neighbor of neighbors.get(id) || []) blocked.add(neighbor);
  const available = new Set(board.vertices.filter(v => v.tiles.length === 3 && !blocked.has(v.id)).map(v => v.id));
  const colors = new Map<string, number>();
  for (const first of available) {
    if (colors.has(first)) continue;
    colors.set(first,0);
    const queue = [first];
    for (let index=0; index<queue.length; index++) {
      const id=queue[index];
      for (const neighbor of neighbors.get(id)!) {
        if (!available.has(neighbor) || colors.has(neighbor)) continue;
        colors.set(neighbor,1-colors.get(id)!); queue.push(neighbor);
      }
    }
  }
  const matches = new Map<string,string>();
  const augment = (left:string, seen:Set<string>):boolean => {
    for (const right of neighbors.get(left)!) {
      if (!available.has(right) || seen.has(right)) continue;
      seen.add(right);
      const previous = matches.get(right);
      if (!previous || augment(previous,seen)) { matches.set(right,left); return true; }
    }
    return false;
  };
  for (const id of available) if (colors.get(id) === 0) augment(id,new Set());
  return available.size - matches.size;
}

export function viableStartingCapacity(board:Board){
 const tiles=new Map(board.tiles.map(t=>[t.id,t]));
 return foundingCapacity({...board,vertices:board.vertices.map(v=>{
  const land=v.tiles.map(id=>tiles.get(id)!),pips=land.reduce((n,t)=>n+(t.number?6-Math.abs(7-t.number):0),0);
  return v.tiles.length===3&&pips>=6&&pips<=12&&new Set(land.filter(t=>t.terrain!=="desert").map(t=>t.terrain)).size>=2?v:{...v,tiles:[]};
 })});
}
export function mapBalance(board:Board){
 const yields=Object.fromEntries(resources.map(r=>[r,board.tiles.filter(t=>t.terrain===r).reduce((n,t)=>n+(t.number?6-Math.abs(7-t.number):0),0)])) as Record<Resource,number>;
 const averages=resources.map(r=>yields[r]/board.tiles.filter(t=>t.terrain===r).length);
 const inland=board.vertices.filter(v=>v.tiles.length===3),pips=inland.map(v=>v.tiles.reduce((n,id)=>{const t=board.tiles.find(t=>t.id===id)!;return n+(t.number?6-Math.abs(7-t.number):0);},0));
 return {yields,resourceYieldSpread:Math.max(...averages)-Math.min(...averages),maxStartingYield:Math.max(...pips),inlandCapacity:foundingCapacity(board),viableStarts:viableStartingCapacity(board)};
}
const cache=new Map<string,Board>();
export function createBoard(size:MapSize,seed:string,style:MapStyle="balanced",shape:MapShape="classic"):Board{
 const cacheKey=[size,seed,style,shape].join("|"),cached=cache.get(cacheKey);if(cached)return structuredClone(cached);
 const board=geometry(size,shape),count=board.tiles.length,deserts=shape==="frontier"?Math.max(3,Math.round(Math.sqrt(count)/1.6)):Math.max(1,Math.round(count/19));
 const terrainPool=apportion<Terrain>(resources,[4,3,4,4,3],count-deserts);
 const numbers=apportion([2,12,3,11,4,10,5,9,6,8],[1,1,2,2,2,2,2,2,2,2],count-deserts);
 const neighbors=board.tiles.map(t=>board.tiles.flatMap((u,i)=>distance(t,u)===1?[i]:[]));
 const triples=board.vertices.filter(v=>v.tiles.length===3).map(v=>v.tiles.map(id=>Number(id.slice(1))));
 let best=Infinity,bestValues:{terrain:Terrain;number:number|null}[]=[];
 const attempts=style==="balanced"?384:1;
 for(let attempt=0;attempt<attempts;attempt++){
  const random=rng(seed+":"+shape+":"+attempt),desertIndices=shape==="frontier"?board.tiles.map((_,i)=>i).sort((a,b)=>Math.abs(board.tiles[a].q)-Math.abs(board.tiles[b].q)||Math.abs(board.tiles[a].r)-Math.abs(board.tiles[b].r)).slice(0,deserts):shuffled(board.tiles.map((_,i)=>i),random).slice(0,deserts);
  const terrain=shuffled(terrainPool,random);board.tiles.forEach((t,i)=>{t.terrain=desertIndices.includes(i)?"desert":terrain.pop()!;t.number=null;});
  const productive=board.tiles.map((t,i)=>t.terrain!=="desert"?i:-1).filter(i=>i>=0);
  let sequence=shuffled(numbers,random);
  if(style==="balanced"){
   const red=shuffled(numbers.filter(n=>n===6||n===8),random),chosen:number[]=[];
   const order=shuffled(productive,random);
   for(const i of order)if(!neighbors[i].some(j=>chosen.includes(j))&&chosen.length<red.length)chosen.push(i);
   if(chosen.length<red.length)continue;
   const ordinary=shuffled(numbers.filter(n=>n!==6&&n!==8),random);
   productive.forEach(i=>{board.tiles[i].number=chosen.includes(i)?red.pop()!:ordinary.pop()!;});
  }else{
   if(style==="classic")productive.sort((a,b)=>Math.hypot(board.tiles[b].x,board.tiles[b].y)-Math.hypot(board.tiles[a].x,board.tiles[a].y)||Math.atan2(board.tiles[a].y,board.tiles[a].x)-Math.atan2(board.tiles[b].y,board.tiles[b].x));
   if(style==="classic"){
    const spiral=[5,2,6,3,8,10,9,12,11,4,8,10,9,4,5,6,3,11],remaining=[...numbers];sequence=[];
    while(remaining.length)for(const n of spiral){const i=remaining.indexOf(n);if(i>=0){sequence.push(n);remaining.splice(i,1);}}
    sequence.reverse();
   }
   productive.forEach(i=>{board.tiles[i].number=sequence.pop()!;});
  }
  let penalty=0,maxYield=0;const means:number[]=[];
  const average=numbers.reduce((n,x)=>n+6-Math.abs(7-x),0)/numbers.length;
  for(const r of resources){const tiles=board.tiles.filter(t=>t.terrain===r),mean=tiles.reduce((n,t)=>n+6-Math.abs(7-t.number!),0)/tiles.length;means.push(mean);penalty+=Math.pow(mean-average,2)*30;}
  for(let i=0;i<count;i++)for(const j of neighbors[i])if(j>i&&board.tiles[i].terrain===board.tiles[j].terrain&&board.tiles[i].terrain!=="desert")penalty+=3;
  for(const ids of triples){const tiles=ids.map(i=>board.tiles[i]),pips=tiles.reduce((n,t)=>n+(t.number?6-Math.abs(7-t.number):0),0);
   maxYield=Math.max(maxYield,pips);if(pips>12)penalty+=(pips-12)*80;if(pips<5)penalty+=(5-pips)*3;
   if(new Set(tiles.map(t=>t.terrain)).size===1)penalty+=25;
  }
  if(penalty>=best)continue;
  if(style==="balanced"){
   if(maxYield>12||Math.max(...means)-Math.min(...means)>1.25)continue;
   if(viableStartingCapacity(board)<MAP_SIZES[size].players*2+2)continue;
   // Neither half of the island may monopolize an entire resource.
   const sorted=[...board.tiles].sort((a,b)=>a.x-b.x),halves=[sorted.slice(0,Math.floor(count/2)),sorted.slice(Math.floor(count/2))];
   if(halves.some(half=>resources.some(r=>!half.some(t=>t.terrain===r))))continue;
  }
  best=penalty;bestValues=board.tiles.map(t=>({terrain:t.terrain,number:t.number}));
 }
 if(!bestValues.length)throw new Error("No balanced layout found for "+size+"/"+shape);
 board.tiles.forEach((t,i)=>Object.assign(t,bestValues[i]));addPorts(board,size,rng(seed+"ports"));
 const xs=board.vertices.map(v=>v.x),ys=board.vertices.map(v=>v.y),minX=Math.min(...xs),minY=Math.min(...ys),pad=88;
 for(const v of board.vertices){v.x+=pad-minX;v.y+=pad-minY;}for(const t of board.tiles){t.x+=pad-minX;t.y+=pad-minY;}
 board.width=Math.max(...xs)-minX+pad*2;board.height=Math.max(...ys)-minY+pad*2;
 if(cache.size>=24)cache.delete(cache.keys().next().value!);cache.set(cacheKey,structuredClone(board));return board;
}
