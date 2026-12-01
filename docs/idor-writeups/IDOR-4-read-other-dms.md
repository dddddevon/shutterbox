# IDOR-4 · Read other people's DMs

| | |
|---|---|
| Type | Horizontal, read (private data) |
| Endpoint | `GET /api/conversations/:id/messages` |
| Code | `backend/src/routes/messages.ts`, route marked `IDOR-4` |
| Impact | Read every private conversation on the platform. The seed data includes a discount code, a door code and an internal ticket number |

## How to find it
1. As `eve` (the default user), message anyone. The URL becomes `/messages/4` (or similar).
2. Change it to `/messages/1`, `/messages/2`, `/messages/3`. The page even shows "You aren't in this conversation", but the server still sends the messages.

## Proof
```http
GET /api/conversations/2/messages HTTP/1.1
Cookie: sb_session=<eve's sb_session cookie, or none: eve is the default>

HTTP/1.1 200 OK
{"id":2,"participants":[{"username":"sam"},{"username":"ava"}],
 "messages":[{"body":"Party is at my place Saturday, door code is 4471", ...}]}
```
Sending into someone else's conversation is still blocked: the flaw is read-only, which mirrors many real reports where read and write endpoints were written by different people.

## Fix
Scope the lookup to conversations the user is in, so a foreign ID simply doesn't exist for them:
```ts
const convo = await db.conversation.findFirst({
  where: { id, participants: { some: { id: me(req).id } } },
});
if (!convo) throw notFound();
```

## Verify
In secure mode the request returns `403 {"error":"You're not in this conversation"}`.
