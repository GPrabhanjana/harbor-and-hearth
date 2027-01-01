import assert from "node:assert/strict";
import {existsSync,readFileSync,statSync} from "node:fs";
import {PAGES,SITE,robots,sitemap,withSite} from "../site.config.ts";

const text=(html:string)=>html.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g," ").replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ");
assert(/^https:\/\/[^/]+$/.test(SITE),"The address has no slash at the end");
const titles=new Set<string>(),descriptions=new Set<string>();
for(const page of PAGES){
 const html=withSite(readFileSync("."+page+"index.html","utf8")),find=(pattern:RegExp)=>html.match(pattern)?.[1]?.replaceAll("&amp;","&")??"";
 assert(!html.includes("%SITE%"),page+" has its address filled in");
 const title=find(/<title>([^<]+)<\/title>/),description=find(/<meta name="description" content="([^"]+)"/);
 assert(title.includes("Hearth & Harbor")&&title.length<=65,page+" title fits a search result");
 assert(description.length>=70&&description.length<=170,page+" description fits a search result: "+description.length);
 assert(!/catan/i.test(title),"Someone else's trademark stays out of our titles");
 titles.add(title);descriptions.add(description);
 assert.equal(find(/<link rel="canonical" href="([^"]+)"/),SITE+page,"Room links point back to the page itself");
 assert.equal(find(/<meta property="og:url" content="([^"]+)"/),SITE+page);
 assert.equal(find(/<meta property="og:title" content="([^"]+)"/),title);assert.equal(find(/<meta property="og:description" content="([^"]+)"/),description);
 const image=find(/<meta property="og:image" content="([^"]+)"/);assert(image.startsWith(SITE+"/"));assert(existsSync("public"+image.slice(SITE.length)));
 assert(!/noindex/i.test(html));assert(sitemap().includes(`<loc>${SITE}${page}</loc>`));
}
assert.equal(titles.size,PAGES.length);assert.equal(descriptions.size,PAGES.length);
assert(robots().includes(`Sitemap: ${SITE}/sitemap.xml`)&&!/Disallow: \/./.test(robots()));
assert(statSync("public/home/share.jpg").size<300_000,"Chat apps skip heavy previews");

// Without this tag Google stops treating the site as verified.
assert(/<head>[\s\S]*<meta name="google-site-verification" content="72HXYSgEpz8M3ibACdrGOU8yblyjrTmd1m5FRCzK1Tg" \/>[\s\S]*<\/head>/.test(readFileSync("index.html","utf8")));

// The game details are valid, and say what the game really offers.
const data=JSON.parse(withSite(readFileSync("index.html","utf8")).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
const game=data["@graph"].find((item:{"@type":unknown})=>Array.isArray(item["@type"]));
assert.deepEqual([game.numberOfPlayers.minValue,game.numberOfPlayers.maxValue,game.offers.price],[2,8,"0"]);
for(const file of [game.image,game.screenshot])assert(existsSync("public"+file.slice(SITE.length)));
assert(!("aggregateRating" in game),"No invented ratings");

// The guide can be read without running anything, and its links lead somewhere.
const guide=readFileSync("how-to-play/index.html","utf8"),words=text(guide);
assert(words.split(" ").length>600&&!guide.includes("<script"));
assert.equal((guide.match(/<h1/g)||[]).length,1);
assert(/inspired by Catan/.test(words)&&/not affiliated with or endorsed by CATAN GmbH/.test(words));
for(const [,link] of guide.matchAll(/href="(\/[^"]*\/|\/)"/g))assert(PAGES.includes(link),link);
for(const [,use] of guide.matchAll(/<use href="#(\w+)"/g))assert(guide.includes(`<symbol id="${use}"`));
console.log("Titles, descriptions, official addresses, sitemap, share picture and the How to play page passed");
