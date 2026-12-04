// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../lib/http.js";
import { isVulnerable } from "../lib/lab.js";
import { runPing, runShell } from "../lib/fakeShell.js";
import { requireAuth } from "../middleware/auth.js";

export const tools = Router();

const body = z.object({ host: z.string().max(200) });

// A safe host is a lab username, a hostname or an IPv4 address: letters, digits, dots, dashes.
const SAFE_HOST = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;

// CMDI-1: in vuln mode the host is pasted into a shell command line, so "ava && cat flag.txt"
// runs a second command. The shell is simulated (lib/fakeShell.ts), never the real one.
tools.post("/ping", requireAuth, (req, res) => {
  // People often type the whole command; accept "ping ava" as well as "ava".
  const host = body.parse(req.body).host.trim().replace(/^ping\s+/i, "");
  if (!host) throw new HttpError(400, "Enter a host to ping, for example ava or 127.0.0.1");

  if (isVulnerable("CMDI-1")) {
    const command = `ping -c 4 ${host}`;
    return res.json({ command, ...runShell(command) });
  }

  // Secure: validate the input, then run ping directly with no shell in between.
  if (!SAFE_HOST.test(host)) {
    throw new HttpError(400, "Only a hostname, a lab username or an IPv4 address is allowed (letters, digits, dots and dashes).");
  }
  res.json({ command: `ping -c 4 ${host}`, ...runPing(host) });
});
