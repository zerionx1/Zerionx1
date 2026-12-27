import {redirect} from "next/navigation";
export default async function Order({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const params=await searchParams;
 const query=new URLSearchParams({mode:"paper"});
 for(const key of ["symbol","instrument","tf"]){const value=params[key];if(typeof value==="string")query.set(key,value)}
 redirect("/dashboard/charts?"+query)
}
