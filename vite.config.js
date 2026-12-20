import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
const wasm = "ort-wasm-simd-threaded.wasm";
const source = () => readFileSync("node_modules/onnxruntime-web/dist/" + wasm);
export default defineConfig({
  worker: { format: "es" },
  plugins: [
    {
      name: "local-wasm",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.endsWith("/" + wasm)) {
            res.setHeader("Content-Type", "application/wasm");
            res.end(source());
          } else next();
        });
      },
    },
  ],
});
