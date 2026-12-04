// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router } from "express";
import { auth } from "./auth.js";
import { users } from "./users.js";
import { posts } from "./posts.js";
import { follows } from "./follows.js";
import { messages } from "./messages.js";
import { subscriptions, invoices, billing } from "./subscriptions.js";
import { admin } from "./admin.js";
import { tools } from "./tools.js";
import { labStatus } from "../lib/lab.js";

export const api = Router();

api.get("/health", (_req, res) => res.json({ ok: true, lab: labStatus().mode, database: Boolean(process.env.DATABASE_URL) }));
api.use("/auth", auth);
api.use("/users", users);
api.use("/", posts); // /feed, /explore, /posts/*
api.use("/follows", follows);
api.use("/conversations", messages);
api.use("/subscriptions", subscriptions);
api.use("/invoices", invoices);
api.use("/billing", billing);
api.use("/admin", admin);
api.use("/tools", tools);
