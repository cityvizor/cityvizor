import type { ReactNode } from "react";
import { hasRole, useIdentity } from "@/auth/auth-store";
import { Notice } from "@/components/ui/primitives";
export function MonitoringGuard({ children }: { children: ReactNode }) {
  useIdentity();
  return hasRole("admin") ? (
    children
  ) : (
    <Notice>Tato stránka je dostupná pouze globálnímu administrátorovi.</Notice>
  );
}
