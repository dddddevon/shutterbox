import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, timeAgo } from "../api/client";
import type { Message, UserLite } from "../api/types";
import { useAuth } from "../auth";
import { Avatar, ErrorNote, Spinner } from "../components/ui";

interface ConvoSummary {
  id: number;
  participants: UserLite[];
  lastMessage: { body: string; createdAt: string } | null;
}
interface Thread {
  id: number;
  participants: UserLite[];
  messages: Message[];
}

function NewChat() {
  const nav = useNavigate();
  const [username, setUsername] = useState("");
  const m = useMutation({
    mutationFn: () => api<{ id: number }>("/conversations", { method: "POST", json: { username: username.trim() } }),
    onSuccess: (r) => {
      setUsername("");
      nav(`/messages/${r.id}`);
    },
  });
  return (
    <form
      className="grid gap-2 border-b border-neutral-200 p-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (username.trim()) m.mutate();
      }}
    >
      <div className="flex gap-2">
        <label htmlFor="new-chat" className="sr-only">Message a username</label>
        <input id="new-chat" className="input" placeholder="Message a username" value={username} onChange={(e) => setUsername(e.target.value)} />
        <button className="btn-ghost">Go</button>
      </div>
      <ErrorNote error={m.error} />
    </form>
  );
}

function ThreadView({ id }: { id: string }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const end = useRef<HTMLDivElement>(null);
  // IDOR-4 target: this id comes straight from the URL.
  const q = useQuery({ queryKey: ["thread", id], queryFn: () => api<Thread>(`/conversations/${id}/messages`), refetchInterval: 5000 });
  const send = useMutation({
    mutationFn: () => api(`/conversations/${id}/messages`, { method: "POST", json: { body } }),
    onSuccess: () => {
      setBody("");
      qc.invalidateQueries({ queryKey: ["thread", id] });
      qc.invalidateQueries({ queryKey: ["convos"] });
    },
  });
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [q.data?.messages.length]);

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <div className="p-4"><ErrorNote error={q.error} /></div>;
  const others = q.data.participants.filter((p) => p.id !== me?.id);
  const amIn = q.data.participants.some((p) => p.id === me?.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-neutral-200 px-4 py-3">
        {others.map((o) => (
          <Link key={o.id} to={`/u/${o.username}`} className="flex items-center gap-2 font-semibold">
            <Avatar user={o} size={28} /> {o.username}
          </Link>
        ))}
        {!amIn && <span className="ml-auto rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-800">You aren't in this conversation</span>}
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {q.data.messages.map((m) => {
          const mine = m.sender.id === me?.id;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${mine ? "bg-brand-500 text-white" : "bg-neutral-100"}`}>
                {!mine && <p className="text-xs font-semibold opacity-70">{m.sender.username}</p>}
                <p className="whitespace-pre-line break-words">{m.body}</p>
                <p className="mt-0.5 text-[10px] opacity-60">{timeAgo(m.createdAt)}</p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <form
        className="flex gap-2 border-t border-neutral-200 p-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (body.trim()) send.mutate();
        }}
      >
        <label htmlFor="msg-body" className="sr-only">Message</label>
        <input id="msg-body" className="input" placeholder="Message…" value={body} onChange={(e) => setBody(e.target.value)} />
        <button className="btn-primary" disabled={!body.trim() || send.isPending}>Send</button>
      </form>
      {send.error && <div className="px-3 pb-3"><ErrorNote error={send.error} /></div>}
    </div>
  );
}

export default function Messages() {
  const { id } = useParams();
  const { me } = useAuth();
  const convos = useQuery({ queryKey: ["convos"], queryFn: () => api<ConvoSummary[]>("/conversations"), refetchInterval: 10000 });
  return (
    <div className="card mx-auto grid h-[calc(100vh-8rem)] max-w-5xl overflow-hidden md:grid-cols-[18rem_1fr]">
      <aside className={`min-h-0 flex-col border-r border-neutral-200 ${id ? "hidden md:flex" : "flex"}`}>
        <h1 className="border-b border-neutral-200 px-4 py-3 font-display text-lg font-bold">Messages</h1>
        <NewChat />
        <div className="flex-1 overflow-y-auto">
          {convos.data?.length === 0 && <p className="p-4 text-sm text-neutral-500">No conversations yet.</p>}
          {convos.data?.map((c) => {
            const other = c.participants.find((p) => p.id !== me?.id) ?? c.participants[0];
            return (
              <Link key={c.id} to={`/messages/${c.id}`} className={`flex items-center gap-3 px-4 py-3 hover:bg-neutral-50 ${String(c.id) === id ? "bg-neutral-100" : ""}`}>
                <Avatar user={other} size={40} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{other.username}</span>
                  <span className="block truncate text-xs text-neutral-500">{c.lastMessage?.body ?? "No messages yet"}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </aside>
      <section className={`min-h-0 ${id ? "block" : "hidden md:grid md:place-items-center"}`}>
        {id ? <ThreadView key={id} id={id} /> : <p className="text-sm text-neutral-500">Pick a conversation or start a new one.</p>}
      </section>
    </div>
  );
}
