import {ImageResponse} from "next/og";
import {NextResponse} from "next/server";
export async function GET(_:Request,{params}:{params:Promise<{size:string}>}){
 const size=Number((await params).size);
 if(![180,192,512].includes(size))return new NextResponse(null,{status:404});
 return new ImageResponse(<svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 100 100">
 <rect width="100" height="100" rx="22" fill="#381526"/>
 <path fill="#FFF2E4" d="M24 26H76L68 35H17ZM66 39L37 65H83L76 74H17L56 39Z"/>
 <path fill="#DDBA7D" d="M55 55L76 37V50H69V46L59 59Z"/>
 </svg>,{width:size,height:size,headers:{"Cache-Control":"public,max-age=86400"}});
}
