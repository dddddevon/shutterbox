// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./auth";
import Layout from "./components/Layout";
import { Empty, ErrorNote, Spinner } from "./components/ui";
import ViewingAs from "./components/ViewingAs";
import Feed from "./pages/Feed";
import Explore from "./pages/Explore";
import ProfilePage from "./pages/Profile";
import PostPage from "./pages/PostPage";
import NewPost from "./pages/NewPost";
import Messages from "./pages/Messages";
import Checkout from "./pages/Checkout";
import Settings from "./pages/Settings";
import InvoicePage from "./pages/Invoice";
import Admin from "./pages/admin/Admin";
import Ping from "./pages/Ping";

// There's no log-in: the server always acts as a lab user (eve by default). This only covers
// the rare case where that user was banned or deleted, for example through IDOR-6.
function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading, error } = useAuth();
  if (loading) return <Spinner />;
  if (error) {
    return (
      <div className="mx-auto grid max-w-xl gap-3">
        <h1 className="font-display text-xl font-bold">Shutterbox can't load</h1>
        <ErrorNote error={error} />
      </div>
    );
  }
  if (!me) {
    return (
      <Empty title="No active lab user">
        <p>The default user may have been banned. Pick another one, or reset the lab data as admin.</p>
        <div className="mt-4 flex justify-center"><ViewingAs /></div>
      </Empty>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/register" element={<Navigate to="/" replace />} />
      {/* The mock payment provider's page lives outside the app shell, like a real hosted checkout. */}
      <Route path="/checkout/:sessionId" element={<RequireAuth><Checkout /></RequireAuth>} />
      <Route element={<Layout />}>
        <Route index element={<RequireAuth><Feed /></RequireAuth>} />
        <Route path="explore" element={<Explore />} />
        <Route path="u/:username" element={<ProfilePage />} />
        <Route path="p/:id" element={<PostPage />} />
        <Route path="new" element={<RequireAuth><NewPost /></RequireAuth>} />
        <Route path="messages" element={<RequireAuth><Messages /></RequireAuth>} />
        <Route path="messages/:id" element={<RequireAuth><Messages /></RequireAuth>} />
        <Route path="settings" element={<RequireAuth><Settings /></RequireAuth>} />
        <Route path="tools/ping" element={<RequireAuth><Ping /></RequireAuth>} />
        <Route path="invoices/:id" element={<RequireAuth><InvoicePage /></RequireAuth>} />
        {/* Anyone can open /admin; the API decides who is really an admin. */}
        <Route path="admin/*" element={<RequireAuth><Admin /></RequireAuth>} />
        <Route path="*" element={<p className="py-10 text-center text-neutral-500">Page not found.</p>} />
      </Route>
    </Routes>
  );
}
