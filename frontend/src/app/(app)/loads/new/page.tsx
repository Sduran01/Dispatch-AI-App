"use client";

import { PageHeader } from "@/components/app-shell";
import { LoadForm } from "@/components/loads/load-form";
import { RequirePermission } from "@/lib/auth";

export default function NewLoadPage() {
  return (
    <RequirePermission permission="loads.create">
      <PageHeader title="New load" description="Enter the details from the rate confirmation." />
      <LoadForm />
    </RequirePermission>
  );
}
