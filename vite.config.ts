import { defineConfig, type Plugin } from "vite-plus";
import { handle } from "./server/api.ts";
import { memoryRedis } from "./server/memory-redis.ts";

/** Serves the API in development, with a leaderboard that's empty on every start. */
function devApi(): Plugin {
  const redis = memoryRedis();
  return {
    name: "dev-api",
    configureServer(server) {
      server.middlewares.use("/api", async (req, res) => {
        let body = "";
        for await (const chunk of req) body += String(chunk);
        const { method } = req;
        const url = new URL(req.originalUrl ?? "/", "http://localhost");
        const response = await handle(
          new Request(url, { method, body: method === "GET" ? undefined : body }),
          redis,
        );
        res.writeHead(response.status, { "Content-Type": "application/json" });
        res.end(await response.text());
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [devApi()],
  build: { modulePreload: { polyfill: false } }, // there's only one script
  fmt: {},
  lint: {
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "vite-plus/vitest-matcher-types": "error",
    },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    options: { typeAware: true, typeCheck: true },
  },
});
