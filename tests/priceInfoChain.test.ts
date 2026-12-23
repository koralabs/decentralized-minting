import { afterEach, describe, expect, it, vi } from "vitest";

// Invariant: with a Demeter key, the price-info read behind an order request goes to that NETWORK's Demeter host.
// Failure mode: an order request still reading hosted Blockfrost fails once it is gone, or an error body is parsed as data.
const calls: { url: string; headers: Record<string, string> }[] = [];
let status = 200;
vi.mock("cross-fetch", () => ({
  fetch: async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/handles/")) return Response.json({ hex: "000de140616263" });
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return Response.json([], { status, headers: status === 429 ? { "retry-after": "60" } : {} });
  },
}));
vi.stubEnv("NETWORK", "preprod");
vi.stubEnv("BLOCKFROST_API_KEY", "");
const { fetchHandlePriceInfoData } = await import("../src/configs/index.js");

afterEach(() => {
  calls.length = 0;
  status = 200;
  delete process.env.DEMETER_BLOCKFROST_API_KEY;
});

describe("price info chain read", () => {
  it("asks Demeter for NETWORK with the Demeter key", async () => {
    process.env.DEMETER_BLOCKFROST_API_KEY = "demeter-fixture";
    await expect(fetchHandlePriceInfoData("price@handle_settings")).rejects.toThrow("Minting Data UTxO Not Found");
    expect(new URL(calls[0].url).host).toBe("cardano-preprod.blockfrost-m1.dmtr.host");
    expect(calls[0].headers["dmtr-api-key"]).toBe("demeter-fixture");
    expect(calls[0].headers.project_id).toBeUndefined();
  });

  it("stops on a stated wait without a second read", async () => {
    process.env.DEMETER_BLOCKFROST_API_KEY = "demeter-fixture";
    status = 429;
    await expect(fetchHandlePriceInfoData("price@handle_settings")).rejects.toThrow("HTTP 429 (retry after 60)");
    expect(calls).toHaveLength(1);
  });
});
