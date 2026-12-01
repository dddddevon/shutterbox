# IDOR-3 · Delete any post

| | |
|---|---|
| Type | Horizontal, write (destructive) |
| Endpoint | `DELETE /api/posts/:id` |
| Code | `backend/src/routes/posts.ts`, route marked `IDOR-3` |
| Impact | Any logged-in user can delete anyone's posts |

## How to find it
1. As `eve` (the default user), upload a post, then delete it while a proxy is running. The request is `DELETE /api/posts/<your id>`.
2. Replay it with the ID of someone else's post, for example sam's post `8`.

The Delete button only appears for the author and admins. That is a UI convenience, not access control.

## Proof
```http
DELETE /api/posts/8 HTTP/1.1
Cookie: sb_session=<eve's sb_session cookie, or none: eve is the default>

HTTP/1.1 204 No Content
```

## Fix
Authentication ("who are you") is not authorisation ("may you do this to this object"):
```ts
if (!isOwner(current, post.authorId) && !isAdmin(current)) throw forbidden("You can only delete your own posts");
```

## Verify
In secure mode the request returns `403`. Reset the data afterwards with `npm run db:seed` or **Admin → Lab controls → Reset**.
