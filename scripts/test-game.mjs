import {spawnSync} from "node:child_process";
const suites=["game","setup","discard","trade","review","host","transport","link","ui","motion","sound","responsive","maps","playthrough"];
for(const suite of suites){
 const result=spawnSync(process.execPath,["--experimental-strip-types","tests/"+suite+".test.ts"],{stdio:"inherit"});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status||1);
}
console.log("All "+suites.length+" game regression suites passed.");
