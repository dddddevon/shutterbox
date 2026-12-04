// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import type { Post, User } from "@prisma/client";
import { canView, type Me } from "./access.js";
import { db } from "./db.js";

export const publicUser = {
  id: true,
  username: true,
  displayName: true,
  role: true,
  subscriptionPriceCents: true,
} as const;

type PostWithAuthor = Omit<Post, "imageData" | "imageMime"> & {
  author: Pick<User, "id" | "username" | "displayName" | "role" | "subscriptionPriceCents" | "isPrivate">;
  _count?: { likes: number; comments: number };
};

/** Shape a post for the client. Locked posts keep their metadata but lose the caption and image. */
export async function toPostDto(post: PostWithAuthor, me: Me | undefined, forceUnlocked = false) {
  const unlocked = forceUnlocked || (await canView(me, post));
  const likedByMe = me
    ? Boolean(await db.like.findUnique({ where: { userId_postId: { userId: me.id, postId: post.id } } }))
    : false;
  return {
    id: post.id,
    author: {
      id: post.author.id,
      username: post.author.username,
      displayName: post.author.displayName,
      role: post.author.role,
      subscriptionPriceCents: post.author.subscriptionPriceCents,
    },
    visibility: post.visibility,
    createdAt: post.createdAt,
    likeCount: post._count?.likes ?? 0,
    commentCount: post._count?.comments ?? 0,
    likedByMe,
    locked: !unlocked,
    caption: unlocked ? post.caption : null,
    imageUrl: unlocked ? `/api/posts/${post.id}/image` : null,
  };
}

/** Everything a post card needs, without the image bytes (those come from /posts/:id/image). */
export const postInclude = {
  id: true,
  authorId: true,
  caption: true,
  visibility: true,
  createdAt: true,
  author: { select: { ...publicUser, isPrivate: true } },
  _count: { select: { likes: true, comments: true } },
} as const;
