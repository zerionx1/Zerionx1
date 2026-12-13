type StoragePort=Pick<Storage,"getItem"|"setItem"|"removeItem">;
type Pending={payload:string;key:string;epoch:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function slot(accountId:string){if(!accountId)throw new Error("Paper account unavailable");return "zerion:paper:pending:v1:"+accountId}
function read(storage:StoragePort,accountId:string):Pending|null{
 const raw=storage.getItem(slot(accountId));if(raw===null)return null;
 const value=JSON.parse(raw) as Partial<Pending>|null;
 if(!value||typeof value.payload!=="string"||typeof value.key!=="string"||!uuid.test(value.key)||typeof value.epoch!=="string")throw new Error("Saved order reference unavailable");
 return value as Pending;
}
export function preparePaperRequest(storage:StoragePort,accountId:string,epoch:string,payload:string,createKey:()=>string):string{
 const prior=read(storage,accountId);
 if(prior){
  if(prior.epoch!==epoch)throw new Error("Your paper account changed. Review order history and resolve the previous request first.");
  if(prior.payload!==payload)throw new Error("A previous order is unconfirmed. Retry its original details or review order history before clearing its reference.");
  return prior.key;
 }
 const key=createKey();if(!uuid.test(key))throw new Error("Invalid order reference");
 storage.setItem(slot(accountId),JSON.stringify({payload,key,epoch}));
 return key;
}
export function clearPaperRequest(storage:StoragePort,accountId:string,key?:string){
 const prior=read(storage,accountId);
 if(prior&&(!key||prior.key===key))storage.removeItem(slot(accountId));
}
