import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import pg from "pg";

// Deliberately run after the final schema push, without reapplying SQL that
// would repair a missing index and conceal a release regression.
test("schema sync preserves payment uniqueness and immutable invoice snapshots", async () => {
  assert.equal(process.env.CI, "true");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.BREEDLOG_ISOLATED_SQL_CERT, "1");
  assert.ok(process.env.DATABASE_URL);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    assert.equal((await db.query("SELECT current_database() AS name")).rows[0].name, "breedlog_test");
    await db.query("BEGIN");
    try {
      const invoice = () => "STITCHWORX-BREEDLOG-" + randomBytes(6).toString("hex").toUpperCase();
      const original = invoice();
      const owner = "test-" + original;
      const insert = async (workspace: string, providerInvoice: string) => {
        const id = "BREEDLOG-" + randomBytes(16).toString("hex").toUpperCase();
        const snapshot = { id, workspace, providerInvoice,
          offer: { provider: "paytoday", product: "breedlog_premium_annual" } };
        await db.query("INSERT INTO breedlog_payment_orders(id,workspace,snapshot,state) VALUES ($1,$2,$3,$4)",
          [id, workspace, snapshot, { status: "pending" }]);
      };
      await insert(owner, original);
      await db.query("SAVEPOINT original");
      await assert.rejects(insert(owner + "-other", original),
        { code: "23505", constraint: "breedlog_unique_provider_invoice" });
      await db.query("ROLLBACK TO SAVEPOINT original");
      await assert.rejects(insert(owner, invoice()),
        { code: "23505", constraint: "breedlog_one_unresolved_annual_checkout" });
      await db.query("ROLLBACK TO SAVEPOINT original");
      await assert.rejects(db.query(
        "UPDATE breedlog_payment_orders SET snapshot = snapshot - 'providerInvoice' WHERE workspace=$1", [owner]),
        /Payment order snapshot is immutable/);
    } finally {
      await db.query("ROLLBACK");
    }
  } finally {
    await db.end();
  }
});
