"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/**
 * A record id passed in the URL (e.g. /drivers?driver=12 from search) that the page
 * should open, and a function that removes it once handled. The page must be inside
 * a Suspense boundary (useSearchParams).
 */
export function useFocusParam(name: string): [number | null, () => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get(name);
  const id = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  const clear = useCallback(() => router.replace(pathname, { scroll: false }), [router, pathname]);
  return [id, clear];
}
