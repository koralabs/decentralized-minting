import type { Cardano as CardanoTypes } from "@cardano-sdk/core";

import { chainApi, chainHttpError } from "./chainApi.js";
import { Cardano } from "./index.js";

type BlockfrostNetwork = "mainnet" | "preprod" | "preview";

interface BlockfrostEpochParametersResponse {
  a0: number | string;
  coins_per_utxo_size?: number | string;
  coins_per_utxo_word?: number | string;
  collateral_percent: number | string;
  cost_models_raw?: Partial<Record<"PlutusV1" | "PlutusV2" | "PlutusV3", number[]>>;
  e_max: number | string;
  key_deposit: number | string;
  max_block_ex_mem: number | string;
  max_block_ex_steps: number | string;
  max_block_header_size: number | string;
  max_block_size: number | string;
  max_collateral_inputs: number | string;
  pool_deposit: number | string;
  max_tx_ex_mem: number | string;
  max_tx_ex_steps: number | string;
  max_tx_size: number | string;
  max_val_size: number | string;
  min_fee_a: number | string;
  min_fee_b: number | string;
  min_fee_ref_script_cost_per_byte?: number | string | null;
  min_pool_cost: number | string;
  min_utxo?: number | string;
  n_opt: number | string;
  price_mem: number | string;
  price_step: number | string;
  protocol_major_ver: number | string;
  protocol_minor_ver: number | string;
  rho: number | string;
  tau: number | string;
}

export interface BlockfrostBuildContext {
  protocolParameters: CardanoTypes.ProtocolParameters;
  validityInterval: CardanoTypes.ValidityInterval;
}

export interface BlockfrostBuildContextDependencies {
  fetchFn?: typeof fetch;
}

const toNumber = (value: number | string, label: string): number => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number(value);
  if (Number.isFinite(parsed)) return parsed;
  throw new Error(`Invalid Blockfrost ${label}: expected a finite number`);
};

const fetchBlockfrostJson = async <T>(
  path: string,
  apiKey: string,
  network: BlockfrostNetwork,
  fetchFn: typeof fetch,
): Promise<T> => {
  const api = chainApi(network, apiKey);
  const response = await fetchFn(`${api.url}${path}`, { headers: api.headers });
  if (!response.ok) throw chainHttpError(`Blockfrost ${path}`, response);
  return response.json() as Promise<T>;
};

const mapCostModels = (value: BlockfrostEpochParametersResponse["cost_models_raw"]): CardanoTypes.CostModels => {
  const costModels = new Map<CardanoTypes.PlutusLanguageVersion, CardanoTypes.CostModel>();
  if (!value) return costModels;
  const versionByName: Record<string, CardanoTypes.PlutusLanguageVersion> = {
    PlutusV1: Cardano.PlutusLanguageVersion.V1,
    PlutusV2: Cardano.PlutusLanguageVersion.V2,
    PlutusV3: Cardano.PlutusLanguageVersion.V3,
  };
  for (const [name, model] of Object.entries(value)) {
    const version = versionByName[name];
    if (version === undefined || !Array.isArray(model)) continue;
    costModels.set(version, model.map((cost, index) => toNumber(cost, `cost model ${name}[${index}]`)));
  }
  return costModels;
};

const mapBlockfrostProtocolParameters = (response: BlockfrostEpochParametersResponse): CardanoTypes.ProtocolParameters => ({
  coinsPerUtxoByte: toNumber(
    response.coins_per_utxo_size ?? response.coins_per_utxo_word ?? response.min_utxo ?? 0,
    "epoch_parameters.coins_per_utxo_size",
  ),
  maxTxSize: toNumber(response.max_tx_size, "epoch_parameters.max_tx_size"),
  maxBlockBodySize: toNumber(response.max_block_size, "epoch_parameters.max_block_size"),
  maxBlockHeaderSize: toNumber(response.max_block_header_size, "epoch_parameters.max_block_header_size"),
  stakeKeyDeposit: toNumber(response.key_deposit, "epoch_parameters.key_deposit"),
  poolDeposit: toNumber(response.pool_deposit, "epoch_parameters.pool_deposit"),
  poolRetirementEpochBound: toNumber(response.e_max, "epoch_parameters.e_max"),
  desiredNumberOfPools: toNumber(response.n_opt, "epoch_parameters.n_opt"),
  poolInfluence: String(response.a0),
  monetaryExpansion: String(response.rho),
  treasuryExpansion: String(response.tau),
  minPoolCost: toNumber(response.min_pool_cost, "epoch_parameters.min_pool_cost"),
  protocolVersion: {
    major: toNumber(response.protocol_major_ver, "epoch_parameters.protocol_major_ver"),
    minor: toNumber(response.protocol_minor_ver, "epoch_parameters.protocol_minor_ver"),
  },
  maxValueSize: toNumber(response.max_val_size, "epoch_parameters.max_val_size"),
  collateralPercentage: toNumber(response.collateral_percent, "epoch_parameters.collateral_percent"),
  maxCollateralInputs: toNumber(response.max_collateral_inputs, "epoch_parameters.max_collateral_inputs"),
  costModels: mapCostModels(response.cost_models_raw),
  prices: {
    memory: toNumber(response.price_mem, "epoch_parameters.price_mem"),
    steps: toNumber(response.price_step, "epoch_parameters.price_step"),
  },
  maxExecutionUnitsPerTransaction: {
    memory: toNumber(response.max_tx_ex_mem, "epoch_parameters.max_tx_ex_mem"),
    steps: toNumber(response.max_tx_ex_steps, "epoch_parameters.max_tx_ex_steps"),
  },
  maxExecutionUnitsPerBlock: {
    memory: toNumber(response.max_block_ex_mem, "epoch_parameters.max_block_ex_mem"),
    steps: toNumber(response.max_block_ex_steps, "epoch_parameters.max_block_ex_steps"),
  },
  minFeeCoefficient: toNumber(response.min_fee_a, "epoch_parameters.min_fee_a"),
  minFeeConstant: toNumber(response.min_fee_b, "epoch_parameters.min_fee_b"),
  minFeeRefScriptCostPerByte: String(response.min_fee_ref_script_cost_per_byte ?? 0),
});

export const getBlockfrostBuildContext = async (
  network: BlockfrostNetwork,
  apiKey: string,
  dependencies: BlockfrostBuildContextDependencies = {},
): Promise<BlockfrostBuildContext> => {
  const epochParameters = await fetchBlockfrostJson<BlockfrostEpochParametersResponse>(
    "/epochs/latest/parameters", apiKey, network, dependencies.fetchFn ?? fetch,
  );

  return {
    protocolParameters: mapBlockfrostProtocolParameters(epochParameters),
    // Deployment txs are built offline and signed manually: no expiry, so no tip or genesis read.
    validityInterval: {},
  };
};
