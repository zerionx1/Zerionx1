import { describe, expect, it } from "vitest";
import { chartViewport,chartPriceRange,chartGeometry } from "./chart-viewport";
describe("chart viewport",()=>{
 it("clamps history boundaries",()=>{expect(chartViewport(200,50,1000)).toEqual({start:0,end:50,count:50,pan:150});expect(chartViewport(200,50,-10)).toEqual({start:150,end:200,count:50,pan:0});expect(chartViewport(4,72,10)).toEqual({start:0,end:4,count:4,pan:0});});
 it("preserves low-price scale",()=>{const r=chartPriceRange([{time:"2026-01-01",open:.0001,high:.00012,low:.00009,close:.00011}]);expect(r.lo).toBeLessThan(.00009);expect(r.hi).toBeGreaterThan(.00012);expect(r.range).toBeLessThan(.0001);});
 it("leaves usable plot width on phones",()=>{const g=chartGeometry(320,440,new Set(["volume","rsi"]));expect(g.plotW).toBeGreaterThan(200);expect(g.chartH).toBeGreaterThan(200);});
});
