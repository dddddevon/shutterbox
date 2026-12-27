import { env } from "./env.js";
import { createApp } from "./app.js";

const app = createApp();
app.listen(env.PORT, () => {
  console.log(`[twinlift] API listening on http://localhost:${env.PORT} (origin ${env.APP_ORIGIN}, ${env.NODE_ENV})`);
});
