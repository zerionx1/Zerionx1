import {createHash} from "node:crypto";
function canonical(value:unknown):string{
 if(value===null||typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
 if(typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 if(value&&typeof value==="object")return "{"+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+":"+canonical(v)).join(",")+"}";
 throw Error("Invalid strategy snapshot");
}
export function strategySnapshotChecksum(version:number,definition:unknown){
 if(!Number.isSafeInteger(version)||version<1)throw Error("Invalid strategy version");
 return createHash("sha256").update(canonical({version,definition})).digest("hex");
}
