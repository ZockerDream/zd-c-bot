import { createServer, type Server } from "node:http";
import { INTERNAL_SECRET_HEADER } from "@zdc/shared";

/**
 * Interne HTTP-API des Bots (nur im Docker-Netz, nicht veröffentlicht).
 * Das Dashboard schickt hier Live-Aktionen hin. Jede Anfrage braucht BOT_INTERNAL_SECRET.
 */
export function startInternalApi(secret: string, port: number, isReady: () => boolean): Server {
  const server = createServer((req, res) => {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers[INTERNAL_SECRET_HEADER] !== secret) return json(401, { error: "unauthorized" });
    if (req.method === "GET" && req.url === "/health") return json(200, { ok: true, discordReady: isReady() });
    return json(404, { error: "not_found" });
  });
  server.listen(port, "0.0.0.0");
  return server;
}
