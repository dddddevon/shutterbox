// Load backend/.env when running outside Docker (Node 22+). Imported first by server.ts.
try {
  process.loadEnvFile();
} catch {
  /* no .env file: rely on real environment variables */
}
