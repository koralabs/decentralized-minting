import { afterEach, describe, expect, it } from "vitest";

import { getBlockfrostBuildContext } from "../src/helpers/cardano-sdk/blockfrostContext.js";
import { fetchBlockfrostUtxos } from "../src/helpers/cardano-sdk/blockfrostUtxo.js";

// Invariant: with a Demeter key, the reads an unsigned deployment tx needs go to Demeter only; without one nothing changes.
// Failure mode: a read still sent to hosted Blockfrost fails after 2027-01-31, or a key is sent to the wrong provider.

const parameters = {
  max_tx_size: 16384, max_block_size: 90112, max_block_header_size: 1100, key_deposit: "2000000", pool_deposit: "500000000",
  e_max: 18, n_opt: 500, a0: 0.3, rho: 0.003, tau: 0.2, min_pool_cost: "170000000", protocol_major_ver: 10, protocol_minor_ver: 0,
  max_val_size: "5000", collateral_percent: 150, max_collateral_inputs: 3, price_mem: 0.0577, price_step: 0.0000721,
  max_tx_ex_mem: "14000000", max_tx_ex_steps: "10000000000", max_block_ex_mem: "62000000", max_block_ex_steps: "20000000000",
  min_fee_a: 44, min_fee_b: 155381, coins_per_utxo_size: "4310", cost_models_raw: { PlutusV3: [1, 2, 3] },
};

const recorder = (answer: (path: string) => Response) => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
    return answer(new URL(String(input)).pathname);
  }) as typeof fetch;
  return { calls, fetchFn };
};
const chain = (path: string) => Response.json(path.endsWith("/parameters") ? parameters : []);

const before = process.env.DEMETER_BLOCKFROST_API_KEY;
afterEach(() => {
  if (before === undefined) delete process.env.DEMETER_BLOCKFROST_API_KEY;
  else process.env.DEMETER_BLOCKFROST_API_KEY = before;
});

const reads = async (fetchFn: typeof fetch) => {
  const context = await getBlockfrostBuildContext("preview", "hosted-key", { fetchFn });
  await fetchBlockfrostUtxos("addr_test1example", "hosted-key", "preview", fetchFn);
  return context;
};

describe("chain reads for unsigned transactions", () => {
  it("go to Demeter with its own key when one is set", async () => {
    process.env.DEMETER_BLOCKFROST_API_KEY = "demeter-key";
    const { calls, fetchFn } = recorder(chain);
    const context = await reads(fetchFn);
    expect(calls.map((c) => c.url)).toEqual([
      "https://cardano-preview.blockfrost-m1.dmtr.host/epochs/latest/parameters",
      "https://cardano-preview.blockfrost-m1.dmtr.host/addresses/addr_test1example/utxos?page=1&count=100",
    ]);
    for (const call of calls) {
      expect(call.headers["dmtr-api-key"]).toBe("demeter-key");
      expect(call.headers.project_id).toBeUndefined();
    }
    expect(context.protocolParameters.maxTxSize).toBe(16384);
    expect(context.validityInterval).toEqual({});
  });

  it("stay on hosted Blockfrost with the given key when no Demeter key is set", async () => {
    delete process.env.DEMETER_BLOCKFROST_API_KEY;
    const { calls, fetchFn } = recorder(chain);
    await reads(fetchFn);
    expect(calls.map((c) => [new URL(c.url).host, c.headers.project_id, c.headers["dmtr-api-key"]])).toEqual([
      ["cardano-preview.blockfrost.io", "hosted-key", undefined],
      ["cardano-preview.blockfrost.io", "hosted-key", undefined],
    ]);
  });

  it("report a stated wait and do not ask again", async () => {
    process.env.DEMETER_BLOCKFROST_API_KEY = "demeter-key";
    const { calls, fetchFn } = recorder(() => new Response("{}", { status: 429, headers: { "retry-after": "30" } }));
    await expect(fetchBlockfrostUtxos("addr_test1example", "", "preview", fetchFn)).rejects.toThrow("HTTP 429 (retry after 30)");
    expect(calls).toHaveLength(1);
  });
});
