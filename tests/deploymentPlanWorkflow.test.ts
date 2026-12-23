import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Invariant: a push or pull request can never reach a step that spends money (handle sessions, deploy funding).
// Failure mode: an unguarded step lets opening a pull request pay the engine to mint a SubHandle.

const workflow = parse(fs.readFileSync(".github/workflows/deployment-plan.yml", "utf8"));
const spends = /ensure_handlecontract_sessions|ensureDeployFunding|MINT_SECRET|POLICY_KEY/;

/** Run the real `setup` job script, as Actions would for this event, and return its matrix. */
const matrixFor = (event: string, network: string) => {
  const script = workflow.jobs.setup.steps[0].run
    .replaceAll("${{ github.event_name }}", event)
    .replaceAll("${{ inputs.network }}", network);
  const output = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plan-matrix-")), "out");
  execFileSync("bash", ["-euc", script], { env: { ...process.env, GITHUB_OUTPUT: output } });
  return JSON.parse(fs.readFileSync(output, "utf8").replace(/^matrix=/, "")).include as { network: string }[];
};

/** The `if:` forms this workflow may use on a spending step. Anything else fails the test. */
const holds = (condition: string | undefined, context: Record<string, string>) =>
  condition === undefined ||
  condition.split("&&").every((clause) => {
    const match = /^\s*(github\.event_name|matrix\.network)\s*(==|!=)\s*'([a-z_]+)'\s*$/.exec(clause);
    if (!match) throw new Error(`unsupported condition on a spending step: ${clause}`);
    return (context[match[1]] === match[3]) === (match[2] === "==");
  });

const reachable = (event: string, network = "") =>
  matrixFor(event, network).flatMap((entry) =>
    workflow.jobs.plan.steps
      .filter((step: object) => spends.test(JSON.stringify(step)))
      .filter((step: { if?: string }) => holds(step.if, { "github.event_name": event, "matrix.network": entry.network }))
      .map((step: { name: string }) => step.name)
  );

describe("deployment plan workflow spending steps", () => {
  it.each(["push", "pull_request"])("are unreachable on %s", (event) => {
    expect(reachable(event)).toEqual([]);
  });

  it("run on a manual dispatch", () => {
    expect(reachable("workflow_dispatch", "preprod")).toEqual([
      "Ensure handlecontract sessions",
      "Ensure deploy funding (seed UTxOs at script home)",
    ]);
  });
});

// Invariant: the Preprod funding step gets the keys the engine script needs and never polls hosted Blockfrost.
// Failure mode: hosted Preprod ends 2026-12-30 and the step waits out its whole poll, or the engine stops for a key.
describe("deploy funding step", () => {
  const step = workflow.jobs.plan.steps.find((s: { name?: string }) => s.name?.startsWith("Ensure deploy funding"));

  it("passes the provider keys to the engine script", () => {
    expect(Object.keys(step.env)).toEqual(expect.arrayContaining(["KOIOS_API_BEARER_TOKEN", "DEMETER_BLOCKFROST_API_KEY"]));
  });

  it("polls Demeter on Preprod and hosted only on Mainnet", () => {
    const poll = step.run.slice(step.run.indexOf('if [ "$NETWORK" = mainnet ]'));
    const [mainnetBranch, otherBranch] = poll.split("else");
    expect(mainnetBranch).toContain("cardano-mainnet.blockfrost.io");
    expect(otherBranch).toContain("blockfrost-m1.dmtr.host");
    expect(step.run).not.toContain("cardano-${{ matrix.network }}.blockfrost.io");
    expect(step.run.indexOf("DEMETER_BLOCKFROST_API_KEY secret is not configured")).toBeLessThan(step.run.indexOf("ensureDeployFunding.ts"));
  });
});
