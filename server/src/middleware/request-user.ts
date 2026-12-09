import { RequestHandler } from "express";
import { db } from "../db";
import { UserToken } from "../schema/user";

const maxDisplayClaimBytes = 512;

function displayClaim(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed &&
    trimmed.length <= maxDisplayClaimBytes &&
    Buffer.byteLength(JSON.stringify(trimmed)) <= maxDisplayClaimBytes
    ? trimmed
    : undefined;
}

export async function loadUser(id: number, accessVersion: number) {
  const rows = await db("app.users as u")
    .leftJoin("app.user_profiles as up", "up.userId", "u.id")
    .select("u.login", "u.name", "u.email", "u.role", "up.profileId")
    .where({ "u.id": id, "u.accessVersion": accessVersion });
  const user = rows[0];
  if (!user) return;

  const identity: UserToken = {
    id,
    login: user.login,
    name: displayClaim(user.name),
    email: displayClaim(user.email),
    roles: ["user"],
    managedProfiles: rows.flatMap(row =>
      row.profileId === null ? [] : [row.profileId]
    ),
    accessVersion,
  };
  if (user.role === "admin" || user.role === "profile-admin")
    identity.roles.push(user.role);
  return identity;
}

export const loadRequestUser: RequestHandler = async (req, res, next) => {
  const token = req.verifiedToken;
  if (token) {
    if (Number.isInteger(token.id) && token.id > 0) {
      if (typeof token.accessVersion === "number") {
        const user = await loadUser(token.id, token.accessVersion);
        if (user) req.user = user;
      }
    } else if (
      req.path.startsWith("/api/import/profiles/") &&
      token.roles?.length === 1 &&
      token.roles[0] === "importer" &&
      Number.isInteger(token.tokenCode)
    ) {
      req.user = token;
    }
  }
  next();
};
