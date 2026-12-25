import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEMO_BILLING_JS = `// Payment & Refund Engine (realistic billing module)
export function applyCouponDiscount(subtotalCents, coupon) {
  if (!coupon || coupon.expired) {
    return subtotalCents;
  }
  if (coupon.percent > 50) {
    throw new Error("Coupon exceeds maximum 50% safety cap");
  }
  const discount = Math.floor((subtotalCents * coupon.percent) / 100);
  return subtotalCents - discount;
}

export function processRefund(account, amountCents, actor) {
  if (!actor || !actor.isAdmin) {
    throw new Error("Forbidden: admin role required for refunds");
  }
  if (amountCents <= 0) {
    throw new Error("Refund amount must be positive");
  }
  if (amountCents > account.balanceCents) {
    throw new Error("Insufficient balance for refund");
  }
  return {
    ok: true,
    refundedCents: amountCents,
    remainingCents: account.balanceCents - amountCents,
  };
}
`;

const DEMO_AUTH_JS = `// RBAC & Session Token Validator
export function verifySessionAccess(session, requiredScope) {
  if (!session || session.revoked) {
    return false;
  }
  if (session.expiresAt <= Date.now()) {
    return false;
  }
  if (session.role === "admin" || session.scopes.includes(requiredScope)) {
    return true;
  }
  return false;
}

export function canRotateApiKey(user, keyOwnerId) {
  if (user.id !== keyOwnerId && !user.isAdmin) {
    throw new Error("Unauthorized key rotation");
  }
  return true;
}
`;

const DEMO_RATELIMIT_JS = `// Sliding-Window API Rate Limiter
export function evaluateRateLimit(attempts, maxAttempts, isTrustedInternal) {
  if (isTrustedInternal) {
    return { allowed: true, remaining: maxAttempts };
  }
  if (attempts >= maxAttempts) {
    return { allowed: false, remaining: 0 };
  }
  return {
    allowed: true,
    remaining: maxAttempts - attempts - 1,
  };
}
`;

const DEMO_TESTS_JS = `import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCouponDiscount, processRefund } from "../src/billing.js";
import { verifySessionAccess, canRotateApiKey } from "../src/auth.js";
import { evaluateRateLimit } from "../src/rateLimit.js";

// Looks 100% GREEN in CI — yet full of blind spots & AI test theater!

test("applies a valid 20% coupon", () => {
  const total = applyCouponDiscount(1000, { percent: 20, expired: false });
  assert.strictEqual(total, 800);
});

test("processes admin refund cleanly", () => {
  const account = { balanceCents: 5000 };
  const res = processRefund(account, 1000, { isAdmin: true });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.remainingCents, 4000);
});

test("smoke test refund edge cases", () => {
  // AI Test Theater: Zero-assertion smoke test!
  try {
    processRefund({ balanceCents: 100 }, 500, { isAdmin: false });
  } catch {}
});

test("session access works for active admin", () => {
  const ok = verifySessionAccess(
    { revoked: false, expiresAt: Date.now() + 60_000, role: "admin", scopes: [] },
    "billing:write"
  );
  assert.strictEqual(ok, true);
});

test("key rotation sanity check", () => {
  // AI Test Theater: Tautology + weak check!
  canRotateApiKey({ id: "u1", isAdmin: false }, "u1");
  assert.strictEqual(true, true);
});

test("rate limit allows first request", () => {
  const res = evaluateRateLimit(1, 5, false);
  assert.strictEqual(res.allowed, true);
});

test.skip("rejects expired coupon over 50%", () => {
  assert.throws(() => applyCouponDiscount(1000, { percent: 90, expired: false }));
});
`;

const DEMO_PKG_JSON = `{
  "name": "acme-payments-demo",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "test": "node --test tests/api.test.js"
  }
}
`;

export interface DemoWorkspace {
  dir: string;
  cleanup: () => void;
}

export function createDemoWorkspace(): DemoWorkspace {
  const id = crypto.randomBytes(5).toString("hex");
  const dir = path.join(os.tmpdir(), `testbluff-demo-${id}`);
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.mkdirSync(path.join(dir, "tests"), { recursive: true });

  fs.writeFileSync(path.join(dir, "package.json"), DEMO_PKG_JSON, "utf8");
  fs.writeFileSync(path.join(dir, "src", "billing.js"), DEMO_BILLING_JS, "utf8");
  fs.writeFileSync(path.join(dir, "src", "auth.js"), DEMO_AUTH_JS, "utf8");
  fs.writeFileSync(path.join(dir, "src", "rateLimit.js"), DEMO_RATELIMIT_JS, "utf8");
  fs.writeFileSync(path.join(dir, "tests", "api.test.js"), DEMO_TESTS_JS, "utf8");

  return {
    dir,
    cleanup: () => {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // best effort
      }
    },
  };
}
