"use client";
import Link from "next/link";
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="z-card space-y-4" role="alert">
      <h2>Workspace interrupted</h2>
      <p>
        Retry this page. If you submitted an order, check Positions before
        trying it again.
      </p>
      {error.digest && <small>Reference {error.digest}</small>}
      <div className="flex gap-3 flex-wrap">
        <button className="z-solid" onClick={reset}>
          Retry
        </button>
        <Link className="z-control" href="/dashboard">
          Home
        </Link>
        <Link className="z-control" href="/dashboard/positions">
          Positions
        </Link>
      </div>
    </section>
  );
}
