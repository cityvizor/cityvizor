import { jwtDecode } from "jwt-decode";
import type { Identity } from "@/api/types";

export function decodeIdentity(token: string | null): Identity | null {
  try {
    const value = jwtDecode<Identity>(token || "");
    return Number.isSafeInteger(value.id) &&
      value.id > 0 &&
      typeof value.login === "string" &&
      Array.isArray(value.roles) &&
      Array.isArray(value.managedProfiles) &&
      value.managedProfiles.every((id) => Number.isSafeInteger(id) && id > 0) &&
      typeof value.exp === "number" &&
      value.exp > Date.now() / 1000
      ? {
          ...value,
          name: typeof value.name === "string" ? value.name.trim() : undefined,
          email:
            typeof value.email === "string" ? value.email.trim() : undefined,
        }
      : null;
  } catch {
    return null;
  }
}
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
      "/api/admin/account/password",
      "/api/admin/profiles",
      "/api/admin/sections",
      "/api/admin/pbo-categories",
    ].includes(path)
  )
    return;
  throw new Error("K této operaci nemáte oprávnění. Obnovte přihlášení.");
}
