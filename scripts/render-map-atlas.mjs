import sharp from "sharp";
import {createBoard,MAP_SHAPE_KEYS,MAP_SHAPES,MAP_SIZES,mapBalance} from "../lib/maps.ts";
const size=process.argv[2]||"grand",width=1440,height=1050;
const colors={lumber:"#427657",brick:"#bd7354",grain:"#d3b24d",wool:"#91ad60",ore:"#9da7a1",desert:"#dcc895"};
let svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'"><rect width="100%" height="100%" fill="#f1e6c8"/><text x="28" y="38" font-family="sans-serif" font-size="22" font-weight="bold" fill="#2e5144">Hearth &amp; Harbor · '+MAP_SIZES[size].tiles+' land · designed for '+MAP_SIZES[size].players+' players</text>';
for(const [i,shape]of MAP_SHAPE_KEYS.entries()){
 const board=createBoard(size,"ATLAS","balanced",shape),x=20+(i%3)*475,y=60+Math.floor(i/3)*485,w=455,h=465;
 const vertices=new Map(board.vertices.map(v=>[v.id,v])),scale=Math.min((w-24)/board.width,(h-70)/board.height),dx=x+(w-board.width*scale)/2,dy=y+44+(h-65-board.height*scale)/2;
 svg+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="14" fill="#377b7d"/><text x="'+(x+16)+'" y="'+(y+29)+'" font-family="sans-serif" font-size="18" font-weight="bold" fill="#fff1ca">'+MAP_SHAPES[shape].label+'</text><g transform="translate('+dx+' '+dy+') scale('+scale+')">';
 for(const t of board.tiles){
  svg+='<polygon points="'+t.vertices.map(id=>vertices.get(id).x+','+vertices.get(id).y).join(' ')+'" fill="'+colors[t.terrain]+'" stroke="#efdaa1" stroke-width="4"/>';
  if(t.number)svg+='<circle cx="'+t.x+'" cy="'+t.y+'" r="17" fill="#fff0c8"/><text x="'+t.x+'" y="'+(t.y+6)+'" text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="bold" fill="'+([6,8].includes(t.number)?'#a93e31':'#314c3d')+'">'+t.number+'</text>';
 }
 for(const p of board.ports){const e=board.edges.find(e=>e.id===p.edge),a=vertices.get(e.a),b=vertices.get(e.b);svg+='<line x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" stroke="#fff5d3" stroke-width="8"/>';}
 svg+='</g><text x="'+(x+16)+'" y="'+(y+h-14)+'" font-family="sans-serif" font-size="12" fill="#f5e6bb">'+board.ports.length+' ocean ports · '+mapBalance(board).viableStarts+' viable inland starts</text>';
}
svg+='</svg>';
await sharp(Buffer.from(svg)).png().toFile("docs/map-atlas.png");
console.log("Rendered docs/map-atlas.png");
