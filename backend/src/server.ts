import "./env.js";
import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import { ZodError } from "zod";
import { MulterError } from "multer";
import { api } from "./routes/index.js";
import { loadUser } from "./middleware/auth.js";
import { HttpError } from "./lib/http.js";
import { labStatus } from "./lib/lab.js";

const app = express();
app.set("trust proxy", "loopback");
app.disable("x-powered-by");

// Keep the raw body so the billing webhook can verify its HMAC signature.
app.use(
  express.json({
    limit: "100kb",
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString("utf8");
    },
  }),
);
app.use(cookieParser());
app.use(loadUser);
app.use("/api", api);

app.use("/api", (_req, res) => res.status(404).json({ error: "No such endpoint" }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return res.status(400).json({ error: `${first.path.join(".") || "body"}: ${first.message}` });
  }
  if (err instanceof MulterError) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  const lab = labStatus();
  console.log(`Shutterbox API on http://localhost:${port}  (LAB_MODE=${lab.mode})`);
  for (const f of lab.flaws) console.log(`  ${f.enabled ? "OPEN  " : "closed"} ${f.id}  ${f.description}`);
});
