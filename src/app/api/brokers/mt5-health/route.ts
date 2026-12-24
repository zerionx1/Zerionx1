import {ok} from "@/lib/security/api-response";
import {probeMt5BridgeHealth} from "@/lib/brokers/mt5-health";
export async function GET(){
 const {gatewayReachable,workerReachable,workerExecutor}=await probeMt5BridgeHealth();
 return ok({ready:gatewayReachable&&workerReachable,gatewayReachable,workerReachable,workerExecutor:workerExecutor==="warm"?"warm":workerExecutor==="lazy"?"lazy":null});
}
