type Screen={section:string;at:number};
export function screenHistory(owner:string,pathname?:string):Screen[]{
 if(!owner)return [];
 try{
  const key="zx-history-"+owner;
  const list=JSON.parse(sessionStorage.getItem(key)??"[]");
  const screens:Screen[]=Array.isArray(list)?list.filter(row=>typeof row?.section==="string"&&Number.isFinite(row.at)&&row.at>0&&row.at<=Date.now()).slice(0,50):[];
  if(pathname&&/^\/dashboard(?:\/[a-z-]+)*$/.test(pathname)&&pathname!=="/dashboard/activity"){
   const section=(pathname.split("/")[2]||"home").replaceAll("-"," ").replace(/^./,s=>s.toUpperCase());
   if(screens[0]?.section!==section){
    screens.unshift({section,at:Date.now()});
    sessionStorage.setItem(key,JSON.stringify(screens.slice(0,50)));
   }
  }
  return screens.slice(0,50);
 }catch{return []}
}
