import { Link } from "react-router-dom";
import type { FollowRequest } from "../../../shared/types";
import { get, post } from "../lib/api";
import { timeAgo } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { AsyncButton, Card, Empty, ErrorBox, Spinner } from "../components/ui";
import { Avatar } from "../components/PostCard";

export function FollowRequests() {
  const reqs = useAsync(() => get<FollowRequest[]>("/follow-requests"));
  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <h1>Follow requests</h1>
      <Card>
        {reqs.loading && <Spinner />}
        <ErrorBox error={reqs.error} />
        {reqs.data?.length === 0 && <Empty>No pending requests.</Empty>}
        <ul className="list">
          {reqs.data?.map((r) => (
            <li key={r.from.id}>
              <Link to={`/u/${r.from.handle}`} className="row" style={{ textDecoration: "none", color: "inherit" }}>
                <Avatar user={r.from} /> <span><strong>{r.from.displayName}</strong> <span className="small muted">@{r.from.handle} · {timeAgo(r.createdAt)}</span></span>
              </Link>
              <div className="row">
                <AsyncButton className="btn small primary" onClick={async () => { await post(`/follow-requests/${r.from.id}/accept`); await reqs.reload(); }}>Accept</AsyncButton>
                <AsyncButton className="btn small" onClick={async () => { await post(`/follow-requests/${r.from.id}/decline`); await reqs.reload(); }}>Decline</AsyncButton>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
