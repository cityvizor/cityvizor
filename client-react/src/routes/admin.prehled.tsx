import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useIdentity } from "@/auth/auth-store";
import { ManagedOverview } from "@/features/monitoring/managed-overview";
import { ErrorMessage, Notice } from "@/components/ui/primitives";
import { AdminOverview } from "@/features/monitoring/overview";
import { useAssignedProfiles } from "@/features/profiles/use-assigned-profiles";
const focuses = ["all", "missing", "preparing", "inactive"] as const;
export const Route = createFileRoute("/admin/prehled")({
  validateSearch: (search: Record<string, unknown>) => ({
    focus: focuses.find((v) => v === search.focus) ?? "all",
  }),
  component: Overview,
});

function Overview() {
  const identity = useIdentity();
  if (identity?.roles.includes("admin")) return <AdminOverview />;
  if (identity?.roles.includes("profile-admin")) return <ProfileOverview />;
  return <Notice>K přehledu nemáte oprávnění.</Notice>;
}

function ProfileOverview() {
  const { assigned, mainProfiles, loading, error } = useAssignedProfiles();
  if (loading) return <p role="status">Načítám přehled…</p>;
  if (error) return <ErrorMessage error={error} />;
  if (mainProfiles.length > 1) return <ManagedOverview assigned={assigned} />;
  const [mainProfile] = mainProfiles;
  if (mainProfile)
    return (
      <Navigate
        to="/admin/profily/$profileId/prehled"
        params={{ profileId: String(mainProfile.id) }}
        replace
      />
    );
  return <Navigate to="/admin/profily" replace />;
}
