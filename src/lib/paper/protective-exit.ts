import type { PaperPosition } from "@/types/paper-trading";
import type { MarketQuote } from "@/types/market";
import { executableQuote } from "@/lib/market-data/executable-quote";

export function protectiveExit(position:PaperPosition,quote:MarketQuote|null|undefined){
 if(!position.quantity||!executableQuote(quote,position.instrumentId))return null;
 const price=quote.price,long=position.quantity>0;
 const stop=position.stopLoss,target=position.targetPrice;
 if(stop!=null&&Number.isFinite(stop)&&stop>0&&(long?price<=stop:price>=stop))return {reason:"stop-loss" as const,price};
 if(target!=null&&Number.isFinite(target)&&target>0&&(long?price>=target:price<=target))return {reason:"target" as const,price};
 return null;
}
