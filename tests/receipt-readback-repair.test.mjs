import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { reconcileHostedDelivery } from "../automation/lib/receipt-reconciliation.mjs";

const baseEnv = {
  LIVE_DELIVERY: "0",
  RECEIPT_RECONCILIATION_ENABLED: "0",
  REPORT_SYNC_URL: "https://mock-hosted-service.example/reports",
  REPORT_SYNC_SECRET: "mock-secret-not-real",
};

test("receipt reconciliation remains disabled by default and makes no request", async () => {
  const result = await reconcileHostedDelivery({
    env: { ...baseEnv },
    fetchImpl: () => assert.fail("disabled reconciliation must not make a request"),
  });
  assert.deepEqual(result, {
    status: "SKIPPED",
    reason: "RECEIPT_RECONCILIATION_DISABLED",
  });
});

test("read-only receipt reconciliation runs with customer delivery disabled", async () => {
  let calls = 0;
  const result = await reconcileHostedDelivery({
    env: { ...baseEnv, RECEIPT_RECONCILIATION_ENABLED: "1" },
    fetchImpl: async (url, options) => {
      calls++;
      assert.equal(
        url,
        "https://mock-hosted-service.example/api/internal/automation/reconcile-delivery",
      );
      assert.equal(options.method, "POST");
      assert.equal(options.body, "{}");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.authorization, `Bearer ${baseEnv.REPORT_SYNC_SECRET}`);
      return Response.json({ checked: 1, confirmed: 1, failed: 0 });
    },
  });

  assert.deepEqual(result, { status: "RECONCILED", checked: 1, confirmed: 1 });
  assert.equal(calls, 1);
  assert.equal(baseEnv.LIVE_DELIVERY, "0");
});

test("customer delivery alone still permits the existing reconciliation path", async () => {
  let calls = 0;
  const result = await reconcileHostedDelivery({
    env: { ...baseEnv, LIVE_DELIVERY: "1" },
    fetchImpl: async () => {
      calls++;
      return Response.json({ checked: 0, confirmed: 0, failed: 0 });
    },
  });
  assert.equal(result.status, "RECONCILED");
  assert.equal(calls, 1);
});

test("hourly workflow has an independent default-off reconciliation gate", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/reconcile-delivery.yml", import.meta.url),
    "utf8",
  );
  assert.match(
    workflow,
    /if: vars\.LIVE_DELIVERY == '1' \|\| vars\.RECEIPT_RECONCILIATION_ENABLED == '1'/,
  );
  assert.match(workflow, /RECEIPT_RECONCILIATION_ENABLED: \$\{\{ vars\.RECEIPT_RECONCILIATION_ENABLED \}\}/);
  assert.doesNotMatch(workflow, /RESEND_API_KEY/);
});
