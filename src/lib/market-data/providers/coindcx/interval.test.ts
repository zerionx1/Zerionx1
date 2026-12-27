import {it,expect} from "vitest";
import {spotBars,spotInterval} from "./interval";
const bars=Array.from({length:10},(_,i)=>({time:i*60000,open:i+2,high:i+5,low:i+1,close:i+3,volume:1})).reverse();
it("rolls up one-minute bars in true time order without double counting",()=>{
 expect(spotBars([...bars,bars[4]!],"5m",600000)).toEqual([
 {time:300000,open:7,high:14,low:6,close:12,volume:5},
 {time:0,open:2,high:9,low:1,close:7,volume:5}]);
});
it("rejects incomplete history and allows a forming candle",()=>{
 expect(spotBars(bars.filter(b=>b.time!==120000),"5m",600000)).toHaveLength(1);
 expect(spotBars(bars,"5m",370000)[0]?.volume).toBe(2);
 expect(spotInterval("30m").source).toBe("15m");
 expect(spotInterval("4h").source).toBe("1h");
});
