import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleApi } from "./api.ts";
import { createStaticHandler } from "./static.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const port = Number(process.env.PORT ?? 8080);
const handleStatic = createStaticHandler(root);

async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  if (await handleApi(req, res)) return;
  await handleStatic(req, res);
}

const server = createServer((req, res) => {
  void handleRequest(req, res).catch(() => {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) res.destroy();
    else res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("Request failed");
  });
});

server.listen(port, "0.0.0.0", () => {
  const address = server.address();
  console.log(`WebTools ready on http://0.0.0.0:${typeof address === "object" && address ? address.port : port}`);
});
