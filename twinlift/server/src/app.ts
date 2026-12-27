/**
 * The Express application: security middleware first, then the API, then the web app.
 */
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { existsSync } from "node:fs";
import path from "node:path";
import { env } from "./env.js";
import { randomId } from "./lib/crypto.js";
import { errorHandler, HttpError } from "./lib/http.js";
import { limitByIp } from "./lib/ratelimit.js";
import { authRouter } from "./auth/routes.js";
import { loadSession, requireAuth } from "./auth/session.js";
import { meRouter } from "./routes/me.js";
import { logsRouter } from "./routes/logs.js";
import { twinRouter } from "./routes/twin.js";
import { formRouter } from "./routes/form.js";
import { mediaRouter } from "./routes/media.js";
import { socialRouter } from "./routes/social.js";
import { aiRouter } from "./routes/ai.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY); // so req.ip is the real client behind a load balancer
  app.set("etag", false);

  app.use((req, res, next) => {
    req.id = randomId(8);
    res.set("X-Request-Id", req.id);
    next();
  });

  // Security headers. The CSP only allows our own scripts; 'wasm-unsafe-eval' is needed to
  // run the on-device pose model (WebAssembly), not to eval JavaScript.
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'", "'wasm-unsafe-eval'"],
        "style-src": ["'self'"],
        "img-src": ["'self'", "data:", "blob:"],
        "media-src": ["'self'", "blob:"],
        "font-src": ["'self'"],
        "connect-src": ["'self'"],
        "worker-src": ["'self'", "blob:"],
        "manifest-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'none'"],
        "frame-ancestors": ["'none'"],
        "form-action": ["'self'"],
        ...(env.secureCookies ? { "upgrade-insecure-requests": [] } : {}),
      },
    },
    strictTransportSecurity: env.isProd ? { maxAge: 63072000, includeSubDomains: true, preload: true } : false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  }));
  app.use((_req, res, next) => {
    res.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=(), usb=()");
    next();
  });

  /**
   * CSRF defence for every state-changing API call:
   *  1. a custom header (X-TL-CSRF) that a cross-site form or <img> cannot add, and that a
   *     cross-site fetch can only add after a CORS preflight, which we never approve;
   *  2. if the browser sent an Origin header, it must be our own origin.
   * Session cookies are also SameSite=Lax. The Apple callback is exempt (it is protected by
   * single-use state + a browser-binding cookie).
   */
  app.use("/api", (req: Request, _res: Response, next: NextFunction) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    if (req.method === "POST" && /^\/auth\/oidc\/[a-z]+\/callback$/.test(req.path)) return next();
    const origin = req.get("origin");
    if (origin && origin !== env.APP_ORIGIN) return next(new HttpError(403, "bad_origin"));
    if (req.get("x-tl-csrf") !== "1") return next(new HttpError(403, "csrf_header_missing"));
    next();
  });

  app.use("/api", limitByIp("api", 600, 60_000));
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use("/api", express.json({ limit: "200kb", strict: true }));
  app.use("/api", loadSession);

  app.get("/api/health", (_req, res) => { res.json({ ok: true }); });
  app.use("/api/auth", authRouter);
  app.use("/api/me", meRouter);
  app.use("/api", requireAuth(), logsRouter);
  app.use("/api/twin", requireAuth(), twinRouter);
  app.use("/api/form", requireAuth(), formRouter);
  app.use("/api/media", requireAuth(), mediaRouter);
  app.use("/api/ai", requireAuth(), aiRouter);
  app.use("/api", requireAuth(), socialRouter);
  app.use("/api", (_req, _res, next) => next(new HttpError(404, "not_found")));

  // The built web app (production). In development Vite serves it instead.
  const dist = path.resolve(env.WEB_DIST);
  if (existsSync(path.join(dist, "index.html"))) {
    app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y", index: false }));
    app.use(express.static(dist, { index: false, maxAge: "1h", setHeaders: (res, file) => {
      if (file.endsWith("sw.js") || file.endsWith(".webmanifest")) res.set("Cache-Control", "no-cache");
    } }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.set("Cache-Control", "no-cache").sendFile(path.join(dist, "index.html"));
    });
  }

  app.use(errorHandler);
  return app;
}
