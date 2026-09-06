import { currentUser } from "@/lib/supabase/rest";
import { verifyStagedMt5Connection } from "@/lib/brokers/mt5-connection-service";
import { fail, ok } from "@/lib/security/api-response";

export async function POST() {
  try {
    const user = await currentUser();
    const result = await verifyStagedMt5Connection(user.id);
    if (result.state === "connected") return ok({ connected: true, pending: false, ...result });
    if (result.state === "pending") return ok({ connected: false, pending: true, ...result }, 202);
    return fail("MT5_CONNECTION_NOT_READY", result.message, 409, result);
  } catch (error) {
    return fail("BROKER_AUTH_FAILED", error instanceof Error ? error.message : "MT5 verification failed", 401);
  }
}
