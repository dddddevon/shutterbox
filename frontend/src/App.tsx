import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./auth";
import Layout from "./components/Layout";
import { Spinner } from "./components/ui";
import { Login, Register } from "./pages/Auth";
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

function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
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
        <Route path="invoices/:id" element={<RequireAuth><InvoicePage /></RequireAuth>} />
        {/* The admin route only checks login here; the API decides who is really an admin. */}
        <Route path="admin/*" element={<RequireAuth><Admin /></RequireAuth>} />
        <Route path="*" element={<p className="py-10 text-center text-neutral-500">Page not found.</p>} />
      </Route>
    </Routes>
  );
}
