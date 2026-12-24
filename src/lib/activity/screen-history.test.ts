import { it,expect } from "vitest";
import { screenHistory } from "./screen-history";
it("keeps navigation local to its signed-in account and discards links and parameters",()=>{
 sessionStorage.clear();
 screenHistory("first","/dashboard/charts");
 screenHistory("first","/dashboard/charts");
 screenHistory("first","/dashboard/activity");
 screenHistory("first","/auth/callback");
 screenHistory("first","/dashboard/charts?symbol=NIFTY");
 expect(screenHistory("second")).toEqual([]);
 expect(screenHistory("first").map(item=>item.section)).toEqual(["Charts"]);
});
