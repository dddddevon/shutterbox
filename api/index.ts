// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
// Vercel serverless entry point. vercel.json sends every /api/* request here, and the
// Express app handles it exactly as it does locally. The React pages are served by Vercel's CDN.
import app from "../backend/src/app.js";

export default app;
