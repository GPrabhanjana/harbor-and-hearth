import {spawn} from "node:child_process";
import {availableParallelism} from "node:os";

/** Slowest first. Each suite is its own process, so they can run side by side. Pass names to run only those. */
const all=["takeover","link","playthrough","game","setup","discard","trade","review","away","host","transport","ui","motion","sound","responsive","boot","search","maps"];
const wanted=process.argv.slice(2),unknown=wanted.filter(name=>!all.includes(name));
if(unknown.length){console.error("No such suite: "+unknown.join(", ")+". Choose from "+all.join(", "));process.exit(1);}
const suites=wanted.length?wanted:all,queue=[...suites],failed=[];

const run=suite=>new Promise(resolve=>{
 const child=spawn(process.execPath,["--experimental-strip-types","tests/"+suite+".test.ts"],{stdio:["ignore","pipe","pipe"]});let output="";
 for(const stream of [child.stdout,child.stderr])stream.on("data",text=>{output+=text;});
 child.on("error",error=>{output+=error.stack;});
 // Printed in one piece, so suites that run together stay readable.
 child.on("close",code=>{if(code!==0)failed.push(suite);console.log((code===0?"ok   ":"FAIL ")+suite+"\n"+output.trimEnd().replace(/^/gm,"     "));resolve();});
});
const worker=async()=>{while(queue.length)await run(queue.shift());};
await Promise.all(Array.from({length:Math.max(2,Math.min(4,availableParallelism()))},worker));
if(failed.length){console.error("\nFailed: "+failed.join(", "));process.exit(1);}
console.log("\nAll "+suites.length+" test suites passed.");
