"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { FullPageSpinner } from "@/components/full-page";
import { homePath, useCurrentUser } from "@/lib/auth";

export default function HomePage() {
  const user = useCurrentUser();
  const router = useRouter();

  useEffect(() => {
    router.replace(homePath(user));
  }, [router, user]);

  return <FullPageSpinner />;
}
