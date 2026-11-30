import type { Metadata } from "next";
import { Suspense } from "react";

import { JoinForm } from "./join-form";

export const metadata: Metadata = { title: "Join your fleet" };

export default function JoinPage() {
  // JoinForm reads ?code= (invite links) with useSearchParams.
  return (
    <Suspense>
      <JoinForm />
    </Suspense>
  );
}
