# IDOR-1 · Premium content bypass

| | |
|---|---|
| Type | Horizontal, read |
| Endpoints | `GET /api/posts/:id`, `GET /api/posts/:id/image` |
| Code | `backend/src/routes/posts.ts`, routes marked `IDOR-1` |
| Impact | Anyone gets every subscriber-only post for free, which defeats the subscription business model |

## How to find it
1. As `eve` (the default user, no subscriptions), open mia's profile. Two tiles say **🔒 Subscribers**.
2. Open a public post of mia's and note the URL: `/p/2`. Post IDs are sequential integers.
3. Change the number to a neighbouring ID such as `/p/3` or `/p/4`.

## Proof
```http
GET /api/posts/3 HTTP/1.1
Cookie: sb_session=<eve's sb_session cookie, or none: eve is the default>

HTTP/1.1 200 OK
{"id":3,"visibility":"subscribers","locked":false,
 "caption":"Full-res: Dolomites sunrise (subscribers)",
 "imageUrl":"/api/posts/3/image", ...}
```
The image URL also returns the file. The profile grid and feed still show the post as locked, because the list endpoints are correct. Only the single-object endpoint forgets the check, which is the classic IDOR pattern.

## Fix
Check that the viewer may see the object before returning it:
```ts
const post = await db.post.findUnique({ where: { id }, include: postInclude });
if (!(await canView(req.me, post))) return res.status(403).json({ locked: true });
```
`canView()` in `backend/src/lib/access.ts` allows the author, admins, followers for follower-only posts, and active subscribers for subscriber posts. Apply it to the image route too, since the image is a second door to the same object.

## Verify
Set `LAB_MODE=secure`, restart, and repeat: `GET /api/posts/3` returns `403 {"error":"Subscribe to see this post"}`.
