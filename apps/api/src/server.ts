import { resolve } from "node:path";
import dotenv from "dotenv";
import { buildApiServer } from "./app.js";

// Load monorepo root .env if present
dotenv.config({ path: resolve(process.cwd(), "../../.env") });

async function start() {
  const { app, config } = await buildApiServer();
  await app.listen({ port: config.API_PORT, host: config.API_HOST });
  console.log(
    `[crypto-intel-api] listening on http://${config.API_HOST}:${config.API_PORT} | DEMO_BYPASS_AUTH=${config.DEMO_BYPASS_AUTH} | Settlement=Sepolia(${config.TELEGRAPH_SETTLEMENT_CHAIN_ID})`,
  );
}

start().catch((err) => {
  console.error("Failed to start API server:", err);
  process.exit(1);
});
