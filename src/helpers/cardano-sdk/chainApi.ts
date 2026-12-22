// Demeter's Blockfrost-compatible API when DEMETER_BLOCKFROST_API_KEY is set (one key per network);
// otherwise hosted Blockfrost with the given key, which ends on 2027-01-31.
export const chainApi = (network: string, apiKey: string) => {
  const demeterKey = process.env.DEMETER_BLOCKFROST_API_KEY?.trim();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (demeterKey) headers["dmtr-api-key"] = demeterKey;
  else headers.project_id = apiKey;
  return {
    url: demeterKey ? `https://cardano-${network}.blockfrost-m1.dmtr.host` : `https://cardano-${network}.blockfrost.io/api/v0`,
    headers,
  };
};

/** Nothing here retries: a stated wait goes to the operator with the failure. */
export const chainHttpError = (what: string, response: Response) => {
  const wait = response.headers?.get("retry-after");
  return new Error(`${what}: HTTP ${response.status}${wait ? ` (retry after ${wait})` : ""}`);
};
