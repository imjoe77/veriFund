import { requireUser } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const principal = await requireUser();
  return (
    <AppShell
      user={{ name: principal.name, email: principal.email, role: principal.role }}
    >
      {children}
    </AppShell>
  );
}
