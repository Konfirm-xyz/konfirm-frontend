import Link from "next/link";

export default function AdminNotFound() {
  return (
    <div className="admin-section">
      <div className="empty">
        <h1>Page not found</h1>
        <p className="sub">
          This admin page doesn&apos;t exist. It may have been moved, renamed, or removed.
        </p>
        <Link href="/admin">
          Back to admin
        </Link>
      </div>
    </div>
  );
}
