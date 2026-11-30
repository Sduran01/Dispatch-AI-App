import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/lib/auth";

export default function SignedInLayout({ children }: LayoutProps<"/">) {
  return (
    <AuthGate>
      <AppShell>{children}</AppShell>
    </AuthGate>
  );
}
