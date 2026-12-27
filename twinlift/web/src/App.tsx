/**
 * Routes + the auth gate.
 * The gate mirrors the server's session states:
 *   anonymous      -> only /login
 *   mfa_required   -> only /mfa (password was right, TOTP still needed)
 *   authenticated  -> the app; but if the account must enrol MFA first, only /mfa/setup
 * The server enforces all of this too; the gate just avoids showing screens that would 401.
 */
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { Layout } from "./components/Layout";
import { StepUpProvider } from "./components/StepUp";
import { Spinner } from "./components/ui";
import { Login } from "./pages/Login";
import { MfaChallenge } from "./pages/Mfa";
import { MfaSetup } from "./pages/MfaSetup";
import { Dashboard } from "./pages/Dashboard";
import { Log } from "./pages/Log";
import { Calibrate } from "./pages/Calibrate";
import { Simulate } from "./pages/Simulate";
import { Profile } from "./pages/Profile";
import { Settings } from "./pages/Settings";
import { Feed } from "./pages/Feed";
import { PostPage } from "./pages/PostPage";
import { UserPage } from "./pages/UserPage";
import { NewPost } from "./pages/NewPost";
import { FollowRequests } from "./pages/FollowRequests";

// The form-check page pulls in MediaPipe (big), so load it only when visited.
const FormCheck = lazy(() => import("./pages/FormCheck").then((m) => ({ default: m.FormCheck })));

function Gate() {
  const { session, me } = useAuth();
  const loc = useLocation();
  if (!session) return <div className="center"><Spinner /></div>;

  if (session.state === "anonymous") {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: loc.pathname }} />} />
      </Routes>
    );
  }
  if (session.state === "mfa_required") {
    return (
      <Routes>
        <Route path="/mfa" element={<MfaChallenge />} />
        <Route path="*" element={<Navigate to="/mfa" replace />} />
      </Routes>
    );
  }
  if (me?.mustEnrollMfa) {
    return (
      <Routes>
        <Route path="/mfa/setup" element={<MfaSetup required />} />
        <Route path="*" element={<Navigate to="/mfa/setup" replace />} />
      </Routes>
    );
  }
  return (
    <Suspense fallback={<div className="center"><Spinner /></div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="log" element={<Log />} />
          <Route path="calibrate" element={<Calibrate />} />
          <Route path="simulate" element={<Simulate />} />
          <Route path="form" element={<FormCheck />} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<Settings />} />
          <Route path="mfa/setup" element={<MfaSetup />} />
          <Route path="feed" element={<Feed mode="feed" />} />
          <Route path="explore" element={<Feed mode="explore" />} />
          <Route path="post/new" element={<NewPost />} />
          <Route path="post/:id" element={<PostPage />} />
          <Route path="u/:handle" element={<UserPage />} />
          <Route path="follow-requests" element={<FollowRequests />} />
          <Route path="login" element={<Navigate to="/" replace />} />
          <Route path="mfa" element={<Navigate to="/" replace />} />
          <Route path="*" element={<div className="card"><h1>Not found</h1></div>} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <StepUpProvider />
        <Gate />
      </BrowserRouter>
    </AuthProvider>
  );
}
