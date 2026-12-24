export function reportedNumber(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function isRealMt5Account(environment: unknown) {
  return environment === "real";
}

export function positionSourceLabel(source: string, mode: "paper" | "live") {
  return mode === "paper" ? source + " · simulation" : source + " · broker";
}
