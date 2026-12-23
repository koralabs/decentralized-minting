#!/usr/bin/env bash
# Local test run recorded by adahandle-deployments/common/test-evidence.sh (replaces the old Actions tests).
set -euo pipefail
( set -e; npm ci )
( set -e; npm run lint )
( set -e; npx vitest run tests/deploymentPlanWorkflow.test.ts tests/chainApi.test.ts tests/priceInfoChain.test.ts )
