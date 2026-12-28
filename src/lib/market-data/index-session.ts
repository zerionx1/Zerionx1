// Conservative window for regular NIFTY index signals. The provider must
// independently confirm a normal open session, including on weekdays.
export function indexWindow(now = Date.now()) {
  const local = new Date(now + 330 * 60000);
  const day = local.getUTCDay(),
    minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return day >= 1 && day <= 5 && minutes >= 555 && minutes < 930;
}

export async function indexSessionOpen(
  readStatus: () => Promise<unknown>,
  now = Date.now(),
) {
  if (!indexWindow(now)) return false;
  try {
    const response = (await readStatus()) as {
      status?: string;
      data?: { exchange?: string; status?: string; last_updated?: number };
    };
    const data = response?.data;
    const age = now - Number(data?.last_updated);
    return (
      response.status === "success" &&
      data?.exchange === "NSE" &&
      data.status === "NORMAL_OPEN" &&
      age >= -5000 &&
      age < 7 * 3600000
    );
  } catch {
    return false;
  }
}
