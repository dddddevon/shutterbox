# TwinLift

A digital twin for powerlifting. One web app for phone, tablet, laptop and desktop (installable as an app).

- **Logs:** training (any exercise, sets × reps × RPE, max attempts, cardio), food (macros, alcohol, supplements, optional AI estimate from a photo), sleep, stress and soreness, bodyweight, injuries, and a medical-conditions field.
- **Predictions:** today's 1RM for squat, bench and deadlift with a 95% range, readiness, a 3-week forecast and peak day.
- **Explanations:** which factors are moving the number, in kg (sleep, protein, alcohol, fatigue...).
- **Today's numbers:** what you can lift for 1-10 reps at RPE 7-10, plus a session plan.
- **What-if simulator:** for example, "deadlift Monday, 6 drinks, 5 h sleep: what happens Thursday?"
- **Calibration:** "I actually lifted 240" re-fits the model to you.
- **Form check:** analysed on your device, reporting the root cause (bracing, positional weakness, bar path...) with evidence, cues and accessories.
- **Social:** feed, follows, likes and comments, with private, followers-only or public posts.
- **Accounts:** sign in with Google, Microsoft or Apple, or email + password. Authenticator-app MFA is required for password accounts and available to everyone.

**Read the full guide:** [`docs/twinlift-guide.html`](docs/twinlift-guide.html). It covers the code map, how the model works, the security design, what to learn, and what to set up before launch. API reference: [`docs/api.md`](docs/api.md).

## Quick start

Needs Node 22.13+.

```bash
npm run install:all
npm run fetch-models --prefix web   # self-hosts the MediaPipe runtime + pose model
npm run dev:server                  # API on :4000
npm run dev:web                     # app on http://localhost:5173
npm test                            # 49 tests (twin model, security, pose maths, form engine)
```

## Production

```bash
npm run build --prefix web
cd server && NODE_ENV=production APP_ORIGIN=https://your.domain DATA_KEY=... TRUST_PROXY=1 npm start
```

The server serves the app and the API from one HTTPS origin. Copy `server/.env.example` for every setting. Back up `DATA_KEY`, `data/twinlift.db` and `data/media/`.

TwinLift gives training estimates, not medical advice.
