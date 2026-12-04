// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
// All ownership and visibility rules live here, so the secure checks are easy to find.
// Controllers call these; the planted flaws skip them when isVulnerable(...) is true.
import type { Post, User } from "@prisma/client";
import { db } from "./db.js";

export type Me = Pick<User, "id" | "role" | "username">;

export async function hasActiveSubscription(subscriberId: number, creatorId: number) {
  const sub = await db.subscription.findFirst({
    where: {
      subscriberId,
      creatorId,
      status: "active",
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date() } }],
    },
  });
  return Boolean(sub);
}

export async function isFollowing(followerId: number, followingId: number) {
  const f = await db.follow.findUnique({
    where: { followerId_followingId: { followerId, followingId } },
  });
  return Boolean(f);
}

/** Can `me` see the full content of this post? */
export async function canView(me: Me | undefined, post: Pick<Post, "authorId" | "visibility"> & { author?: Pick<User, "isPrivate"> }) {
  if (me && (me.id === post.authorId || me.role === "admin")) return true;
  let authorPrivate = post.author?.isPrivate;
  if (authorPrivate === undefined) {
    const a = await db.user.findUnique({ where: { id: post.authorId }, select: { isPrivate: true } });
    authorPrivate = a?.isPrivate ?? false;
  }
  if (post.visibility === "subscribers") {
    return Boolean(me) && (await hasActiveSubscription(me!.id, post.authorId));
  }
  if (post.visibility === "followers" || authorPrivate) {
    return Boolean(me) && (await isFollowing(me!.id, post.authorId));
  }
  return true;
}

export const isOwner = (me: Me, ownerId: number) => me.id === ownerId;
export const isAdmin = (me: Me | undefined) => me?.role === "admin";

export async function isParticipant(userId: number, conversationId: number) {
  const c = await db.conversation.findFirst({
    where: { id: conversationId, participants: { some: { id: userId } } },
    select: { id: true },
  });
  return Boolean(c);
}
