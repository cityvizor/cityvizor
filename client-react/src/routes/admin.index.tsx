import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useIdentity } from "@/auth/auth-store";
export const Route = createFileRoute("/admin/")({
  component: AdminIndex,
});

function AdminIndex() {
  const identity = useIdentity();
  if (
    identity?.roles.includes("profile-admin") &&
    !identity.roles.includes("admin")
  )
    return <Navigate to="/admin/prehled" search={{ focus: "all" }} replace />;
  return <Navigate to="/admin/profily" replace />;
}
