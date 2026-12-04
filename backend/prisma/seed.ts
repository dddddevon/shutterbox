// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import "../src/env.js";
import { resetAndSeed } from "../src/lib/seedData.js";
import { db } from "../src/lib/db.js";

// `npm run db:seed` always resets. `--if-empty` (used by Docker on start) only seeds a fresh database.
const ifEmpty = process.argv.includes("--if-empty");

async function main() {
  if (ifEmpty && (await db.user.count()) > 0) {
    console.log("Database already has data, skipping seed.");
    return;
  }
  const r = await resetAndSeed();
  console.log(`Seeded ${r.users} users and ${r.posts} posts.`);
}

main().finally(() => db.$disconnect());
