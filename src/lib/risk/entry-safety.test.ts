import { describe,it,expect,vi,beforeEach } from "vitest";
vi.mock("server-only",()=>({}));
vi.mock("./kill-switch-store",()=>({getKillSwitch:vi.fn()}));
import { getKillSwitch } from "./kill-switch-store";
import { assertNewEntryAllowed } from "./entry-safety";
const state=vi.mocked(getKillSwitch);
beforeEach(()=>state.mockReset());
describe("entry safety",()=>{
 it("allows paper entries only when pause is off",async()=>{state.mockResolvedValue({enabled:false,scope:"account",reason:""});await expect(assertNewEntryAllowed("paper")).resolves.toBeUndefined()});
 it("blocks paused accounts",async()=>{state.mockResolvedValue({enabled:true,scope:"account",reason:""});await expect(assertNewEntryAllowed("paper")).rejects.toThrow("emergency stop")});
 it("fails closed when persistence is unavailable",async()=>{state.mockRejectedValue(new Error("database failure"));await expect(assertNewEntryAllowed("paper")).rejects.toThrow("Unable to verify")});
 it("blocks unverified live execution",async()=>{await expect(assertNewEntryAllowed("live")).rejects.toThrow("Live trading is not available")});
});
