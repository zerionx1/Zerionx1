/** A failed data source is unavailable, never an empty or zero-valued account. */
export async function loadDashboardSection<T>(name:string,load:()=>Promise<T>):Promise<T|null>{
 try{return await load()}catch(error){const e=error as {name?:unknown;status?:unknown};console.error("[dashboard] section unavailable",{section:name,kind:typeof e?.name==="string"?e.name:"Error",status:typeof e?.status==="number"?e.status:undefined});return null}
}
