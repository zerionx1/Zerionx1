import { executableQuote } from "@/lib/market-data/executable-quote";
import { fail, ok } from "@/lib/security/api-response";
import { paperStore } from "@/lib/paper/paper-store";
import { quoteStore } from "@/lib/market/quote-store";
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    positionId?: string;
  } | null;
  if (!body?.positionId)
    return fail("VALIDATION_ERROR", "positionId is required", 400);
  try {
    const p = await paperStore.getPosition(body.positionId);
    if (!p)
      return fail("PAPER_POSITION_NOT_FOUND", "Paper position not found", 404);
    const quote=await quoteStore.get(p.instrumentId??p.symbol).catch(()=>null);
    if(!executableQuote(quote,p.instrumentId))return fail("QUOTE_UNAVAILABLE","A recent market price is unavailable. Try again when updates resume.",409);
    const exitPrice=quote.price*(p.paperRate??1);
    return ok(await paperStore.closePosition(body.positionId, exitPrice));
  } catch {
    return fail(
      "PAPER_EXIT_FAILED",
      "Unable to confirm the exit. Review your positions before retrying.",
      400,
    );
  }
}
