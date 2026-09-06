export type UpstoxFailureCategory =
  | "AUTH"
  | "TOKEN"
  | "SEARCH"
  | "MAPPING"
  | "CANDLES"
  | "WEBSOCKET"
  | "OPTIONS"
  | "QUOTE"
  | "DATA_UNAVAILABLE"
  | "PROVIDER";

export class UpstoxApiError extends Error {
  readonly status: number;
  readonly providerCode: string;
  readonly category: UpstoxFailureCategory;

  constructor(
    message: string,
    status = 502,
    providerCode = "UPSTOX_PROVIDER_ERROR",
    category: UpstoxFailureCategory = "PROVIDER",
  ) {
    super(message);
    this.name = "UpstoxApiError";
    this.status = status;
    this.providerCode = providerCode;
    this.category = category;
  }
}

export function upstoxCategoryFor(
  status: number,
  code: string,
  fallback: UpstoxFailureCategory = "PROVIDER",
): UpstoxFailureCategory {
  const normalized = code.toUpperCase();
  if (normalized.includes("TOKEN") || status === 401 || status === 403) return "TOKEN";
  if (normalized === "UDAPI1173" || normalized.includes("SEARCH")) return "SEARCH";
  return fallback;
}

export function sanitizedUpstoxError(error: unknown) {
  if (error instanceof UpstoxApiError) {
    return {
      code: error.providerCode,
      category: error.category,
      message: error.message,
      status: error.status,
    };
  }
  return {
    code: "UPSTOX_PROVIDER_ERROR",
    category: "PROVIDER" as const,
    message: error instanceof Error ? error.message : "Upstox provider request failed",
    status: 502,
  };
}
