import { app } from "./app.js";
import { labStatus } from "./lib/lab.js";

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  const lab = labStatus();
  console.log(`Shutterbox API on http://localhost:${port}  (LAB_MODE=${lab.mode})`);
  for (const f of lab.flaws) console.log(`  ${f.enabled ? "OPEN  " : "closed"} ${f.id}  ${f.description}`);
});
