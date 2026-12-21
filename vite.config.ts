import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

function folderAssets(route: string, folder: string, contentType?: string): Plugin {
  const source = resolve(__dirname, folder);
  return {
    name: `${folder}-assets`,
    configureServer(server) {
      server.middlewares.use(route, (req, res, next) => {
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
        const type =
          contentType ??
          (file.endsWith(".png")
            ? "image/png"
            : file.endsWith(".jpg") || file.endsWith(".jpeg")
              ? "image/jpeg"
              : file.endsWith(".webp")
                ? "image/webp"
                : file.endsWith(".json")
                  ? "application/json; charset=utf-8"
                  : file.endsWith(".csv")
                    ? "text/csv; charset=utf-8"
                    : file.endsWith(".txt")
                      ? "text/plain; charset=utf-8"
                      : "application/octet-stream");
        res.setHeader("Content-Type", type);
        void import("node:fs").then(({ createReadStream }) => {
          createReadStream(file).pipe(res);
        });
      });
    },
    closeBundle() {
      if (!existsSync(source)) return;
      cpSync(source, resolve(__dirname, `dist/${folder}`), { recursive: true });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [
    folderAssets("/dialogue", "dialogue", "application/json; charset=utf-8"),
    folderAssets("/art", "art"),
    folderAssets("/data", "data"),
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
