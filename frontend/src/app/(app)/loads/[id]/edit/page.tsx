"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import { PageHeader } from "@/components/app-shell";
import { FullPageSpinner } from "@/components/full-page";
import { LoadForm } from "@/components/loads/load-form";
import { errorMessage } from "@/components/management";
import { RequirePermission } from "@/lib/auth";
import { queries } from "@/lib/queries";

function EditLoad({ id }: { id: number }) {
  const { data, isPending, error } = useQuery(queries.load(id));
  if (isPending) return <FullPageSpinner />;
  if (error) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  return (
    <>
      <PageHeader title={`Edit load ${data.load_number}`} />
      {/* Keyed by id so the form resets if another load is opened. */}
      <LoadForm key={data.id} load={data} />
    </>
  );
}

export default function EditLoadPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <RequirePermission permission="loads.update">
      <EditLoad id={Number(id)} />
    </RequirePermission>
  );
}
