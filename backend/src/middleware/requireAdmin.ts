import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../lib/http.js";

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.me) throw new HttpError(401, "No active lab user");
  if (req.me.role !== "admin") throw new HttpError(403, "Admins only");
  next();
}
