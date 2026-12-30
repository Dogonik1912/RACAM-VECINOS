import { handleAlertEdgeRequest } from "../_shared/edge-handler.ts";

const jwkRaw = Deno.env.get("ALERT_GPS_TEST_JWK");
const nowRaw = Deno.env.get("ALERT_GPS_TEST_NOW");
if (!jwkRaw || !nowRaw) throw new Error("Missing isolated smoke-test environment");
const jwk = JSON.parse(jwkRaw);
const nowSeconds = Number(nowRaw);
if (!Number.isSafeInteger(nowSeconds)) throw new Error("Invalid isolated smoke-test clock");

const keyRegistry = {
  "fixture-community-node": {
    status: "active",
    keys: {
      "node-fixture-key": {
        jwk,
        notBefore: nowSeconds - 60,
        notAfter: nowSeconds + 3600,
        revokedAt: null,
      },
    },
  },
};

Deno.serve((request) => handleAlertEdgeRequest(request, { keyRegistry, nowSeconds }));
