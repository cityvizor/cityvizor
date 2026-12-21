import type { Identity } from "@/api/types";

export function identityScope(identity: Identity | null) {
  return JSON.stringify(
    identity && [
      identity.id,
      identity.login,
      [...identity.roles].sort(),
      [...identity.managedProfiles].sort((a, b) => a - b),
    ],
  );
}
export function assertRequestPermission(
  path: string,
  identity: Identity | null,
) {
  if (
    !path.startsWith("/api/admin/") &&
    !path.startsWith("/api/import/profiles/")
  )
    return;
  const admin = identity?.roles.includes("admin");
  if (admin) return;
  const manager = identity?.roles.includes("profile-admin");
  const profile = path.match(
    /^\/api\/(?:admin|import)\/profiles\/([1-9]\d*)(?:\/|$)/,
  );
  if (
    manager &&
    profile &&
    identity?.managedProfiles.includes(Number(profile[1]))
  )
    return;
  if (
    manager &&
    [
      "/api/admin/account",
      "/api/admin/profiles",
      "/api/admin/sections",
      "/api/admin/pbo-categories",
    ].includes(path)
  )
    return;
  throw new Error("K této operaci nemáte oprávnění. Obnovte přihlášení.");
}
