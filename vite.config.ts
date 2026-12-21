import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

function dialogueAssets(): Plugin {
  const source = resolve(__dirname, "dialogue");
  return {
    name: "dialogue-assets",
    configureServer(server) {
      server.middlewares.use("/dialogue", (req, res, next) => {
        if (!existsSync(source)) {
          next();
          return;
        }
        const url = req.url?.split("?")[0] ?? "/";
        const file = resolve(source, `.${url}`);
        if (!file.startsWith(source) || !existsSync(file)) {
          next();
          return;
        }
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        void import("node:fs").then(({ createReadStream }) => {
          createReadStream(file).pipe(res);
        });
      });
    },
    closeBundle() {
      if (!existsSync(source)) return;
      cpSync(source, resolve(__dirname, "dist/dialogue"), { recursive: true });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [dialogueAssets()],
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
