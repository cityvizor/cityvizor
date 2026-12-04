import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { profiles } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { useIdentity } from "@/auth/auth-store";

export function useAssignedProfiles() {
  const identity = useIdentity();
  const enabled =
    identity?.roles.includes("profile-admin") === true &&
    !identity.roles.includes("admin") &&
    identity.managedProfiles.length > 0;
  const query = useQuery({
    queryKey: keys.profiles,
    queryFn: ({ signal }) => profiles(signal),
    enabled,
  });
  const assigned = useMemo(() => {
    if (!enabled) return [];
    const ids = new Set(identity.managedProfiles);
    return (query.data ?? [])
      .filter((profile) => ids.has(profile.id))
      .sort((a, b) => a.name.localeCompare(b.name, "cs") || a.id - b.id);
  }, [enabled, identity, query.data]);

  return {
    assigned,
    mainProfiles: assigned.filter((profile) => profile.parent === null),
    loading: enabled && query.isPending,
    error: enabled ? query.error : null,
  };
}
