import { TruckIcon } from "lucide-react";
import Link from "next/link";

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10">
      <Link href="/login" className="flex items-center gap-2 text-lg font-semibold">
        <TruckIcon className="size-6" />
        Dispatch Assistant
      </Link>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
