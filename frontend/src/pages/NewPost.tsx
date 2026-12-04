// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import type { Post, Visibility } from "../api/types";
import { useAuth } from "../auth";
import { ErrorNote } from "../components/ui";

export default function NewPost() {
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const isCreator = me?.role === "creator" || me?.subscriptionPriceCents;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return setError("Choose an image first");
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("image", file);
    fd.append("caption", caption);
    fd.append("visibility", visibility);
    try {
      const post = await api<Post>("/posts", { method: "POST", body: fd });
      await qc.invalidateQueries();
      nav(`/p/${post.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto grid max-w-xl gap-5">
      <div><h1 className="page-title">New post</h1><p className="page-sub">Share a photo with your followers or subscribers.</p></div>
      <label htmlFor="new-image" className="card grid aspect-square cursor-pointer place-items-center overflow-hidden border-2 border-dashed border-brand-200 bg-gradient-to-br from-brand-50 to-blush-50 text-center text-sm text-neutral-500 transition hover:border-brand-300">
        {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <span className="grid gap-2"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-2xl shadow-soft" aria-hidden>📷</span><span className="font-semibold text-ink">Click to choose a photo</span><span>JPEG, PNG, WebP or GIF, up to 4 MB</span></span>}
      </label>
      <input
        id="new-image"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setFile(f);
          setPreview(f ? URL.createObjectURL(f) : null);
        }}
      />
      <div>
        <label className="label" htmlFor="new-caption">Caption</label>
        <textarea id="new-caption" className="input min-h-24" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} />
      </div>
      <fieldset className="grid gap-2">
        <legend className="label">Who can see it</legend>
        {(
          [
            ["public", "Everyone"],
            ["followers", "Followers only"],
            ["subscribers", "Paying subscribers only"],
          ] as const
        ).map(([v, label]) => (
          <label key={v} className={`flex items-center gap-2 text-sm ${v === "subscribers" && !isCreator ? "opacity-50" : ""}`}>
            <input type="radio" name="visibility" value={v} checked={visibility === v} disabled={v === "subscribers" && !isCreator} onChange={() => setVisibility(v)} />
            {label}
          </label>
        ))}
        {!isCreator && (
          <p className="text-xs text-neutral-500">To post for subscribers, set a monthly price in <Link to="/settings" className="font-semibold text-brand-600">Settings</Link>.</p>
        )}
      </fieldset>
      <ErrorNote error={error} />
      <button className="btn-primary" disabled={busy || !file}>{busy ? "Sharing…" : "Share"}</button>
    </form>
  );
}
