import {ImageResponse} from "next/og";
import {NextResponse} from "next/server";
export async function GET(_:Request,{params}:{params:Promise<{size:string}>}){
 const size=Number((await params).size);
 if(![180,192,512].includes(size))return new NextResponse(null,{status:404});
 return new ImageResponse(<svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 100 100">
 <rect width="100" height="100" fill="#421B29"/>
 <path d="M24 28H73L26 72H76" stroke="#F1DDE0" strokeWidth="10" fill="none" strokeLinejoin="round"/>
 <circle cx="73" cy="49" r="6" fill="#A64C61"/>
 </svg>,{width:size,height:size,headers:{"Cache-Control":"public,max-age=86400"}});
}
