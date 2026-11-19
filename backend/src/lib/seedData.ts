// Seed data for the lab. Every account's password is "password123".
// The data is fake and chosen so each IDOR flaw has something worth stealing.
import fs from "node:fs";
import bcrypt from "bcryptjs";
import { db } from "./db.js";
import { UPLOAD_DIR, uploadPath } from "./uploads.js";

/** Draw a simple landscape-style SVG so the seed needs no binary assets. */
function scene(n: number, label: string) {
  const hues = [[18, 330], [200, 260], [150, 190], [40, 10], [280, 220], [90, 160]][n % 6];
  const [a, b] = hues;
  const sunX = 250 + ((n * 137) % 600);
  const hills = Array.from({ length: 3 }, (_, i) => {
    const y = 700 + i * 90;
    const h = (n * 53 + i * 71) % 120;
    return `<path d="M0 ${y} Q 270 ${y - 120 - h} 540 ${y - 20} T 1080 ${y - 40} V1080 H0Z" fill="hsl(${b},${40 + i * 10}%,${30 - i * 7}%)" opacity="0.92"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${a},80%,72%)"/><stop offset="1" stop-color="hsl(${b},70%,55%)"/></linearGradient></defs>
<rect width="1080" height="1080" fill="url(#g)"/>
<circle cx="${sunX}" cy="360" r="120" fill="hsl(${a + 20},95%,88%)"/>
${hills}
<text x="48" y="1032" font-family="Helvetica, Arial, sans-serif" font-size="40" fill="white" opacity="0.85">${label}</text>
</svg>`;
}

function writeImage(n: number, label: string) {
  const name = `seed-${n}.svg`;
  fs.writeFileSync(uploadPath(name), scene(n, label));
  return name;
}

export async function seed() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const passwordHash = await bcrypt.hash("password123", 10);
  const mk = (data: { username: string; email: string; displayName: string; bio?: string; role?: "user" | "creator" | "admin"; subscriptionPriceCents?: number; isPrivate?: boolean }) =>
    db.user.create({ data: { passwordHash, ...data } });

  const admin = await mk({ username: "admin", email: "admin@shutterbox.test", displayName: "Shutterbox Admin", role: "admin", bio: "Keeps the lights on." });
  const mia = await mk({ username: "mia", email: "mia@shutterbox.test", displayName: "Mia Hart", role: "creator", subscriptionPriceCents: 499, bio: "Landscape photographer. Subscribers get full-res edits and behind-the-scenes." });
  const leo = await mk({ username: "leo", email: "leo@shutterbox.test", displayName: "Leo Park", role: "creator", subscriptionPriceCents: 299, bio: "Street and night photography. Premium sets every Friday." });
  const sam = await mk({ username: "sam", email: "sam@shutterbox.test", displayName: "Sam Rivera", bio: "Just here for the views." });
  const ava = await mk({ username: "ava", email: "ava@shutterbox.test", displayName: "Ava Chen", isPrivate: true, bio: "Private account. Friends only." });
  const eve = await mk({ username: "eve", email: "eve@shutterbox.test", displayName: "Eve", bio: "New here. Definitely not an attacker." });

  let n = 0;
  const post = (authorId: number, caption: string, visibility: "public" | "followers" | "subscribers" = "public") => {
    n += 1;
    return db.post.create({ data: { authorId, caption, visibility, imagePath: writeImage(n, caption.slice(0, 32)) } });
  };

  const miaPublic = await post(mia.id, "Golden hour over the ridge");
  await post(mia.id, "Morning fog, Lake Bled");
  const miaPremium1 = await post(mia.id, "Full-res: Dolomites sunrise (subscribers)", "subscribers");
  await post(mia.id, "Lightroom preset pack, download link inside", "subscribers");
  await post(leo.id, "Neon rain, Shinjuku");
  await post(leo.id, "Premium set: Night trains vol. 3", "subscribers");
  await post(leo.id, "Behind the scenes: my night kit", "subscribers");
  const samPost = await post(sam.id, "First post! Weekend hike");
  await post(sam.id, "Family dinner (followers only)", "followers");
  await post(ava.id, "Birthday party with friends");
  await post(ava.id, "My new apartment");

  await db.follow.createMany({
    data: [
      { followerId: sam.id, followingId: mia.id },
      { followerId: sam.id, followingId: leo.id },
      { followerId: sam.id, followingId: ava.id },
      { followerId: ava.id, followingId: sam.id },
      { followerId: ava.id, followingId: leo.id },
      { followerId: eve.id, followingId: mia.id },
      { followerId: mia.id, followingId: leo.id },
    ],
  });

  await db.like.createMany({
    data: [
      { userId: sam.id, postId: miaPublic.id },
      { userId: ava.id, postId: miaPublic.id },
      { userId: eve.id, postId: miaPublic.id },
      { userId: mia.id, postId: samPost.id },
    ],
  });
  await db.comment.createMany({
    data: [
      { postId: miaPublic.id, authorId: sam.id, body: "This is unreal." },
      { postId: miaPublic.id, authorId: leo.id, body: "Those colours!" },
      { postId: miaPremium1.id, authorId: sam.id, body: "Worth every cent." },
    ],
  });

  const periodEnd = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  const subSamMia = await db.subscription.create({
    data: { subscriberId: sam.id, creatorId: mia.id, status: "active", priceCents: 499, providerRef: "cs_mock_seed_sam_mia", currentPeriodEnd: periodEnd },
  });
  const subAvaLeo = await db.subscription.create({
    data: { subscriberId: ava.id, creatorId: leo.id, status: "active", priceCents: 299, providerRef: "cs_mock_seed_ava_leo", currentPeriodEnd: periodEnd },
  });
  await db.invoice.createMany({
    data: [
      { subscriptionId: subSamMia.id, amountCents: 499, last4: "4242", billingName: "Sam Rivera", billingAddress: "12 Fake Street, Springfield" },
      { subscriptionId: subAvaLeo.id, amountCents: 299, last4: "1881", billingName: "Ava Chen", billingAddress: "9 Example Ave, Apt 4, Riverton" },
    ],
  });

  const dm = async (a: number, b: number, lines: [number, string][]) => {
    const c = await db.conversation.create({ data: { participants: { connect: [{ id: a }, { id: b }] } } });
    for (const [from, body] of lines) await db.message.create({ data: { conversationId: c.id, senderId: from, body } });
  };
  await dm(sam.id, mia.id, [
    [sam.id, "Hey Mia, love the Dolomites set. Do you do prints?"],
    [mia.id, "Thanks Sam! Yes, email me and I'll send a discount code: MIA-PRINTS-25"],
  ]);
  await dm(ava.id, sam.id, [
    [ava.id, "Party is at my place Saturday, door code is 4471"],
    [sam.id, "Perfect, see you there"],
  ]);
  await dm(leo.id, admin.id, [
    [leo.id, "Hi, can you check why my payout is late?"],
    [admin.id, "Looking into it. Internal ticket #5521."],
  ]);

  await db.report.create({ data: { postId: samPost.id, reporterId: eve.id, reason: "Spam" } });

  return { users: 6, posts: n };
}

/** Wipe everything and seed again. Used by `npm run db:seed` and the admin Lab controls. */
export async function resetAndSeed() {
  await db.$executeRawUnsafe(
    `TRUNCATE "AuditLog","Report","Message","_ConversationToUser","Conversation","Invoice","Subscription","Follow","Like","Comment","Post","User" RESTART IDENTITY CASCADE`,
  );
  for (const f of fs.readdirSync(UPLOAD_DIR)) if (f.startsWith("seed-")) fs.rmSync(uploadPath(f));
  return seed();
}
