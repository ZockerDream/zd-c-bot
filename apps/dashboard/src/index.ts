import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { fileURLToPath } from "node:url";
import { runMigrations } from "@zdc/db";
import { INTERNAL_SECRET_HEADER, databaseUrl } from "@zdc/shared";
import { loadConfig } from "./config.js";

const config = loadConfig();
await runMigrations(databaseUrl());

const app = Fastify({ logger: true, trustProxy: config.trustProxy });

app.get("/api/health", async () => ({ ok: true }));

// Zustand des Bots über dessen interne API (nur im Docker-Netz erreichbar).
app.get("/api/bot/health", async (_req, reply) => {
  try {
    const res = await fetch(`${config.botInternalUrl}/health`, {
      headers: { [INTERNAL_SECRET_HEADER]: config.botInternalSecret },
      signal: AbortSignal.timeout(3000)
    });
    return reply.code(res.status).send(await res.json());
  } catch {
    return reply.code(503).send({ ok: false, error: "bot_unreachable" });
  }
});

// Weboberfläche (gebaut mit Vite) als statische Dateien.
const webRoot = fileURLToPath(new URL("../web-dist", import.meta.url));
await app.register(fastifyStatic, { root: webRoot });
app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "not_found" });
  return reply.sendFile("index.html");
});

await app.listen({ host: "0.0.0.0", port: config.port });
app.log.info(`Dashboard bereit. Öffentliche Adresse: ${config.publicUrl}`);
