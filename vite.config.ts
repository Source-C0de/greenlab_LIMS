import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  base: "/",
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    host: true,
    port: 3000,
    watch: {
      ignored: ["**/.puku/**", "**/.puku"],
    },
    // Forward same-origin /api/* requests to the dev backend on localhost:8000.
    // Avoids CORS during development; in prod, the app talks to an absolute URL.
    //
    // If the backend is running inside Docker on a different host, override
    // the target via VITE_API_PROXY_TARGET=http://host.docker.internal:8000
    // in .env.local. (vite.config.ts itself can't read .env at config time,
    // so this stays as the default; users on Docker should run the backend
    // with --network host OR use port-forwarding that makes it visible at
    // http://localhost:8000 on the host.)
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET || "http://localhost:8000",
        changeOrigin: true,
        secure: false,
        // The backend is restarted often during development, and the
        // browser re-requests `/api/v1/auth/refresh` + `/api/v1/auth/me`
        // on every page load. While the backend's port is not yet
        // accepting connections, Vite printed a full stack trace per
        // request — a wall of `AggregateError [ECONNREFUSED]` that buried
        // the real output.
        //
        // ECONNREFUSED is the EXPECTED state during a restart, so it gets
        // ONE short line instead of a stack trace. Every OTHER error (a
        // bad target, a TLS failure, a DNS failure) still logs in full, so
        // a genuine proxy misconfiguration is not masked.
        //
        // Vite registers its own `error` listener AFTER `configure` runs,
        // and that listener logs unconditionally — it has no "already
        // handled" check. So this handler is installed on the next tick,
        // once Vite's listener exists, and Vite's is removed. Only then
        // does this handler become the sole owner of the response.
        configure(proxy) {
          setTimeout(() => {
            // Drop Vite's default listener (it logs unconditionally) so this
            // handler is the sole owner of the error response.
            proxy.removeAllListeners("error");

            proxy.on("error", (err, _req, res) => {
              const code = (err as NodeJS.ErrnoException)?.code;
              if (code === "ECONNREFUSED") {
                console.warn(
                  "[vite] backend not reachable — is it running? (ECONNREFUSED)",
                );
              } else {
                // Anything else is a real misconfiguration: log it in full.
                console.error(`[vite] http proxy error: ${err.message}`);
                console.error(err.stack);
              }

              // The socket may have failed before the response object
              // exists; in that case there is nothing to write to.
              if (!res) return;
              if (!res.headersSent && !res.writableEnded) {
                res.writeHead(502, { "Content-Type": "application/json" });
                res.end(
                  JSON.stringify({ error: { code: "backend_unavailable" } }),
                );
              }
            });
          }, 0);
        },
      },
    },
  },
});
