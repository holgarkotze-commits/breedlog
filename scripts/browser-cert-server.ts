import express from "express";
import { createServer } from "node:http";
import { registerRoutes } from "../server/routes";
import { setupVite } from "../server/vite";

// Test auth and synthetic checkout must never run against a farmer database or
// a public interface. This harness is disposable and owned by Playwright.
if (process.env.NODE_ENV !== "test" || process.env.USE_IN_MEMORY_STORAGE !== "1") {
  throw new Error("Browser certification requires explicit isolated test storage");
}
const app = express();
app.use(express.json({ limit: "20mb" }));
const server = createServer(app);
// A second route stack exercises the real payment ledger with a signed,
// in-process fixture. Other browser suites still use disabled checkout.
const { sharedShop } = await import("../tests/helpers/paytoday-shared");
const { storage } = await import("../server/storage");
const paymentApp = express();
const shop = sharedShop(storage.paymentTransaction, storage.paymentTransaction, true);
await registerRoutes(server, paymentApp, shop.service);
app.use((req, res, next) => {
  if (req.path.startsWith("/api/") && req.get("x-browser-payment-fixture") === "annual") {
    return paymentApp(req, res);
  }
  next();
});
await registerRoutes(server, app);
await setupVite(server, app);
server.listen(5000, "127.0.0.1");
