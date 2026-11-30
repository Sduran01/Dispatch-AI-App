// Only same-site relative paths are accepted as redirect targets, so a crafted
// ?next= link cannot send a user to another site after login.
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return "/";
  }
  return next;
}

export function loginUrl(next?: string): string {
  const target = safeNext(next);
  if (target === "/" || target.startsWith("/login")) return "/login";
  return `/login?next=${encodeURIComponent(target)}`;
}
