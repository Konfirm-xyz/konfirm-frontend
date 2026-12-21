/** Build a login URL that returns the user to `nextPath` after sign-in (login reads `?next=`). */
export function loginUrl(nextPath: string): string {
  return `/login?next=${encodeURIComponent(nextPath)}`;
}
