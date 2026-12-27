# TwinLift HTTP API

All endpoints live under `/api`. Types are in `shared/types.ts`.

Rules for every request:

- Auth is an `HttpOnly` session cookie set by the server. The web app never sees a token.
- Every request that changes something (POST, PUT, PATCH, DELETE) must send the header
  `X-TL-CSRF: 1`, and its `Origin` must be the app's own origin. Otherwise: `403`.
- Errors are `{ "error": string, "issues"?: [{path, message}] }` with a 4xx/5xx status.
- `401` = not signed in, `403` = signed in but not allowed (or MFA step-up needed:
  `{ "error": "step_up_required" }`), `404` = does not exist *or you may not see it*
  (we never reveal that something exists if you can't see it), `429` = rate limited.

## Auth

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/auth/session` | | `SessionState` |
| GET | `/auth/providers` | | `{ providers: ProviderId[], password: true }` |
| GET | `/auth/oidc/:provider/start?next=/path` | | 302 to Google/Microsoft/Apple |
| GET/POST | `/auth/oidc/:provider/callback` | (from provider) | 302 to `/` or `/mfa` |
| POST | `/auth/register` | `{ email, password, displayName }` | `SessionState` (then `mustEnrollMfa`) |
| POST | `/auth/login` | `{ email, password }` | `SessionState` |
| POST | `/auth/mfa/verify` | `{ code }` (6-digit TOTP or recovery code) | `SessionState` |
| POST | `/auth/mfa/totp/setup` | | `{ secret, otpauthUrl }` (not active until confirmed) |
| POST | `/auth/mfa/totp/confirm` | `{ code }` | `{ recoveryCodes: string[] }` (shown once) |
| POST | `/auth/mfa/totp/disable` | `{ code }` | `{ ok: true }` (blocked for password accounts) |
| POST | `/auth/mfa/recovery/regenerate` | `{ code }` | `{ recoveryCodes: string[] }` |
| POST | `/auth/step-up` | `{ code }` | `{ ok: true }` (unlocks sensitive actions for 10 min) |
| POST | `/auth/logout` | | `{ ok: true }` |
| GET | `/auth/sessions` | | `SessionInfo[]` |
| DELETE | `/auth/sessions/:id` | | `{ ok: true }` |
| POST | `/auth/sessions/revoke-others` | | `{ ok: true }` |
| POST | `/auth/password` | `{ current, next }` | `{ ok: true }` |

## Profile and account

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/me` | | `Me` |
| PATCH | `/me/profile` | `ProfileUpdate` | `Me` |
| GET | `/me/export` | | JSON download of all your data (step-up) |
| DELETE | `/me` | `{ confirm: "DELETE" }` | `{ ok: true }` (step-up) |

## Logs (all scoped to the signed-in user)

Each resource supports `GET ?from=YYYY-MM-DD&to=YYYY-MM-DD`, `POST` (create),
`PUT /:id` (replace), `DELETE /:id`.

| Path | Item type | Input type |
|---|---|---|
| `/workouts` | `Workout` | `WorkoutInput` |
| `/meals` | `MealEntry` | `MealInput` |
| `/sleep` | `SleepEntry` | `SleepInput` (one per date: POST upserts) |
| `/wellness` | `WellnessEntry` | `WellnessInput` (one per date: POST upserts) |
| `/bodyweight` | `BodyweightEntry` | `BodyweightInput` (one per date: POST upserts) |
| `/injuries` | `Injury` | `InjuryInput` |

## Digital twin

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/twin?days=120&forecast=21` | | `TwinResponse` |
| POST | `/twin/calibrate` | `CalibrationInput` | `CalibrationResult` (also logs the set) |
| POST | `/twin/simulate` | `SimulationInput` | `SimulationResult` |

## Form check

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/form` | | `FormAnalysis[]` (newest first) |
| GET | `/form/:id` | | `FormAnalysis` |
| POST | `/form` | `FormAnalysisInput` | `FormAnalysis` (server re-runs the findings engine on `metrics` and ignores a client `report`) |
| DELETE | `/form/:id` | | `{ ok: true }` |
| POST | `/form/:id/narrative` | | `FormAnalysis` with `aiNarrative` (needs AI consent + server key) |

## Media

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/media?kind=image\|video` | raw bytes, `Content-Type: application/octet-stream` | `MediaUploadResult` |
| GET | `/media/:id` | | the file, if you may see it |
| DELETE | `/media/:id` | | `{ ok: true }` (owner only) |

Images: JPEG or PNG, max 8 MB, metadata (EXIF/GPS) stripped on the server. The web app also
re-encodes photos before upload. Videos: MP4/MOV/WebM, max 150 MB, location atoms zeroed.

## AI (optional: only when the server has an Anthropic key and the user turned on AI consent)

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/ai/status` | | `{ enabled: boolean, consent: boolean }` |
| POST | `/ai/food-estimate` | `{ mediaId }` | `FoodEstimate` |

## Social

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/feed?cursor=` | | `Page<Post>` (you + people you follow) |
| GET | `/explore?cursor=` | | `Page<Post>` (public posts) |
| POST | `/posts` | `PostInput` | `Post` |
| GET | `/posts/:id` | | `Post` |
| DELETE | `/posts/:id` | | `{ ok: true }` (author only) |
| POST | `/posts/:id/like` | | `{ likeCount, likedByMe }` |
| DELETE | `/posts/:id/like` | | `{ likeCount, likedByMe }` |
| GET | `/posts/:id/comments` | | `Comment[]` |
| POST | `/posts/:id/comments` | `{ body }` | `Comment` |
| DELETE | `/comments/:id` | | `{ ok: true }` (comment author or post author) |
| GET | `/users/:handle` | | `UserCard` |
| GET | `/users/:handle/posts?cursor=` | | `Page<Post>` |
| GET | `/users/search?q=` | | `PublicUser[]` |
| POST | `/users/:handle/follow` | | `UserCard` (pending if their profile is private) |
| DELETE | `/users/:handle/follow` | | `UserCard` |
| GET | `/follow-requests` | | `FollowRequest[]` |
| POST | `/follow-requests/:userId/accept` | | `{ ok: true }` |
| POST | `/follow-requests/:userId/decline` | | `{ ok: true }` |
