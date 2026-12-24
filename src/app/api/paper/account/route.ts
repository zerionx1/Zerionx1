import { fail, ok } from "@/lib/security/api-response";
import { paperStore } from "@/lib/paper/paper-store";

export async function GET() {
  try { return ok(await paperStore.getAccount()); } catch { return fail("ACCOUNT_UNAVAILABLE","Unable to load your paper account. Try again.",503); }
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { startingBalance?: unknown } | null;
  const amount = Number(body?.startingBalance);
  if (!Number.isFinite(amount) || amount < 1000 || amount > 100_000_000) {
    return fail("VALIDATION_ERROR", "Enter paper capital between 1,000 and 100,000,000.", 400);
  }
  try {
    if((await paperStore.getAccount()).currency!=="INR")return fail("CURRENCY_MISMATCH","Existing account is not INR; currency migration must be reviewed.",409);
    return ok(await paperStore.setStartingBalance(amount));
  } catch {
    return fail("PAPER_ACCOUNT_UPDATE_FAILED", "Unable to change capital. Close open positions and refresh your account before trying again.", 409);
  }
}

export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as { startingBalance?: unknown } | null;
  const raw = body?.startingBalance;
  const amount = raw == null ? undefined : Number(raw);
  if (amount !== undefined && (!Number.isFinite(amount) || amount < 1000 || amount > 100_000_000)) {
    return fail("VALIDATION_ERROR", "Invalid reset capital", 400);
  }
  try { if((await paperStore.getAccount()).currency!=="INR")return fail("CURRENCY_MISMATCH","Existing account is not INR; currency migration must be reviewed.",409); return ok(await paperStore.resetAccount(amount)); } catch { return fail("PAPER_RESET_UNCONFIRMED","Unable to confirm the reset. Refresh your account before trying again.",409); }
}
