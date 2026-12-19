import { linkCredential } from "./credentials";
import { createHash, randomBytes, randomUUID } from "crypto";
import { Knex } from "knex";
import { db } from "../db";
import { UserRecord } from "../schema/database/user";

const table = "cityvizor_auth.invitation";
type Invitation = {
  id: string;
  userId: number;
  issuedBy: number;
  targetRole: string;
  email: string;
  recoveryVersion: number | null;
  tokenDigest: string;
};

type IssueResult =
  | { status: 201; id: string; token: string; userId: number }
  | { status: 403 | 404 | 409 };

type InvitationDetails = Pick<Invitation, "id" | "email"> & {
  issuedAt: Date;
  expiresAt: Date;
  deliveryStatus: "pending" | "sent" | "failed";
  status: "pending" | "accepted" | "revoked" | "expired";
};

const isActiveAdmin = (
  user?: Pick<UserRecord, "role" | "disabledAt">
): boolean => user?.role === "admin" && !user.disabledAt;

function matchesInvitation(
  target: Pick<UserRecord, "authUserId" | "password" | "disabledAt" | "role">,
  recovery: boolean
): boolean {
  if (target.disabledAt) return false;
  if (target.role !== "admin" && target.role !== "profile-admin") return false;
  const hasCredentials = Boolean(target.authUserId || target.password);
  return recovery ? hasCredentials : !hasCredentials;
}

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const open = (query: Knex.QueryBuilder) =>
  query.whereNull("acceptedAt").whereNull("revokedAt");
const valid = (query: Knex.QueryBuilder) =>
  open(query).where("expiresAt", ">", db.raw("clock_timestamp()"));

async function lockAccounts(
  trx: Knex.Transaction,
  issuerId: number,
  userId?: number
) {
  const accounts = await trx<UserRecord>("app.users")
    .select(
      "id",
      "role",
      "authUserId",
      "disabledAt",
      "name",
      "login",
      "accessVersion",
      "password"
    )
    .whereIn("id", userId === undefined ? [issuerId] : [issuerId, userId])
    .orderBy("id")
    .forUpdate();
  return {
    issuer: accounts.find(account => account.id === issuerId),
    target: accounts.find(account => account.id === userId),
  };
}

export async function getInvitation(
  userId: number
): Promise<InvitationDetails | undefined> {
  return db(table)
    .where({ userId })
    .orderBy("issuedAt", "desc")
    .first(
      "id",
      "email",
      "issuedAt",
      "expiresAt",
      "deliveryStatus",
      db.raw(`CASE
      WHEN accepted_at IS NOT NULL THEN 'accepted'
      WHEN revoked_at IS NOT NULL THEN 'revoked'
      WHEN expires_at <= now() THEN 'expired'
      ELSE 'pending' END AS status`)
    );
}

export async function issueInvitation(
  issuerId: number,
  email: string,
  recipient: number | { name: string; role: string; managedProfiles: number[] },
  recovery = false
): Promise<IssueResult> {
  const id = randomUUID();
  const existing = typeof recipient === "number";
  const token = randomBytes(32).toString("base64url");
  return db.transaction(async trx => {
    const { issuer, target } = await lockAccounts(
      trx,
      issuerId,
      existing ? recipient : undefined
    );
    if (!isActiveAdmin(issuer)) return { status: 403 };
    if (recovery && (!existing || recipient === issuerId))
      return { status: 403 };
    const details = existing ? target : recipient;
    if (!details) return { status: 404 };
    if (target && !matchesInvitation(target, recovery)) return { status: 409 };
    if (target?.authUserId) {
      const verified = await trx("cityvizor_auth.user")
        .where({ id: target.authUserId })
        .whereRaw('"emailVerified"')
        .first("id");
      if (verified) return { status: 409 };
    }

    const loginOwner = await trx("app.users")
      .whereRaw("lower(login) = ?", [email])
      .modify(query => {
        if (target) query.whereNot({ id: target.id });
      })
      .first("id");
    if (loginOwner) return { status: 409 };
    const emailOwner = await trx("cityvizor_auth.user")
      .where({ email })
      .first("id");
    if (emailOwner) return { status: 409 };

    let userId: number;
    if (existing) {
      userId = recipient;
      if (!recovery) {
        await trx("app.users")
          .where({ id: userId })
          .update({ login: email, email });
      }
    } else {
      const [account] = await trx("app.users").insert(
        { login: email, email, role: recipient.role, name: recipient.name },
        ["id"]
      );
      userId = account.id;
      if (recipient.managedProfiles.length)
        await trx("app.user_profiles").insert(
          recipient.managedProfiles.map(profileId => ({ userId, profileId }))
        );
    }
    await trx(table)
      .where({ email })
      .modify(open)
      .where("expiresAt", "<=", trx.fn.now())
      .update({ revokedAt: trx.fn.now() });
    await trx(table).where({ userId }).modify(open).update({
      revokedAt: trx.fn.now(),
      revokedBy: issuerId,
    });
    await trx(table).insert({
      id,
      userId,
      email,
      issuedBy: issuerId,
      targetRole: details.role,
      tokenDigest: digest(token),
      issuedAt: trx.raw("clock_timestamp()"),
      recoveryVersion: recovery ? target?.accessVersion : null,
      expiresAt: trx.raw("clock_timestamp() + ?::interval", [
        recovery ? "30 minutes" : "48 hours",
      ]),
    });
    return { status: 201, id, token, userId };
  });
}

export async function recordInvitationDelivery(
  id: string,
  sent: boolean
): Promise<number> {
  return db(table)
    .where({ id })
    .update({ deliveryStatus: sent ? "sent" : "failed" });
}

export async function revokePendingInvitations(
  trx: Knex.Transaction,
  issuerId: number,
  userId: number,
  invitationId?: string
): Promise<number> {
  const invitation = trx(table).where({ userId }).modify(valid);
  if (invitationId) invitation.where({ id: invitationId });
  return invitation.update({
    revokedAt: trx.fn.now(),
    revokedBy: issuerId,
  });
}

export async function revokeInvitation(
  issuerId: number,
  userId: number,
  invitationId: string
): Promise<204 | 403 | 404 | 409> {
  return db.transaction(async trx => {
    const { issuer, target } = await lockAccounts(trx, issuerId, userId);
    if (!isActiveAdmin(issuer)) return 403;
    if (!target) return 404;
    return (await revokePendingInvitations(trx, issuerId, userId, invitationId))
      ? 204
      : 409;
  });
}

export async function acceptInvitation(
  token: string,
  password: string,
  hashPassword: (password: string) => Promise<string>
): Promise<204 | 409 | 410> {
  const candidate = await db<Invitation>(table)
    .where({ tokenDigest: digest(token) })
    .modify(valid)
    .first();
  if (!candidate) return 410;
  const passwordHash = await hashPassword(password);

  return db.transaction(async trx => {
    const recovery = candidate.recoveryVersion !== null;
    const initial = recovery
      ? await trx("app.users")
          .where({ id: candidate.userId })
          .first("authUserId")
      : undefined;
    if (initial?.authUserId) {
      const { rows } = await trx.raw(
        "SELECT cityvizor_auth.try_identity_lock(?) AS acquired",
        [initial.authUserId]
      );
      if (!rows[0].acquired) return 409;
    }
    const { issuer, target } = await lockAccounts(
      trx,
      candidate.issuedBy,
      candidate.userId
    );
    const invitation = await trx<Invitation>(table)
      .where({ id: candidate.id })
      .modify(valid)
      .forUpdate()
      .first();
    if (!invitation || !target || !isActiveAdmin(issuer)) return 410;
    if (target.role !== invitation.targetRole) return 410;
    if (!matchesInvitation(target, recovery)) return 410;
    if (recovery) {
      if (invitation.issuedBy === target.id) return 410;
      if (target.accessVersion !== invitation.recoveryVersion) return 410;
      if (target.authUserId !== initial?.authUserId) return 410;
    }

    if (target.authUserId) {
      // Preserve the identity and MFA. The credential trigger revokes sessions and challenges.
      const { rowCount } = await trx.raw(
        `
        UPDATE cityvizor_auth."user" SET email = ?, "emailVerified" = true, "updatedAt" = now()
        WHERE id = ? AND NOT "emailVerified"
      `,
        [invitation.email, target.authUserId]
      );
      if (!rowCount) return 410;
      const updated = await trx.raw(
        `
        UPDATE cityvizor_auth.account SET password = ?, "updatedAt" = now()
        WHERE "userId" = ? AND "providerId" = 'credential'
      `,
        [passwordHash, target.authUserId]
      );
      if (updated.rowCount !== 1) throw new Error("Missing credential");
    } else {
      const linked = await linkCredential(
        trx,
        target,
        invitation.email,
        passwordHash,
        {
          verified: true,
          retireLegacy: recovery,
        }
      );
      if (!linked) return 409;
    }
    await trx("app.users")
      .where({ id: target.id })
      .update({
        email: invitation.email,
        ...(!recovery && { login: invitation.email }),
      });
    // The password change just invalidated the locked recovery link in this transaction.
    await trx(table)
      .where({ id: invitation.id })
      .update({ acceptedAt: trx.fn.now(), revokedAt: null });
    return 204;
  });
}

export async function reserveInvitationAttempt(
  key: string,
  limit: number
): Promise<boolean> {
  const { rows } = await db.raw<{ rows: unknown[] }>(
    `
    WITH expired AS (
      SELECT key FROM cityvizor_auth.invitation_limit
      WHERE window_start < now() - interval '1 day' AND key <> ?
      ORDER BY window_start LIMIT 100 FOR UPDATE SKIP LOCKED
    ), removed AS (
      DELETE FROM cityvizor_auth.invitation_limit USING expired
      WHERE invitation_limit.key = expired.key
    )
    INSERT INTO cityvizor_auth.invitation_limit AS bucket (key, window_start, attempts)
      VALUES (?, date_trunc('minute', now()), 1)
    ON CONFLICT (key) DO UPDATE SET
      window_start = EXCLUDED.window_start,
      attempts = CASE WHEN bucket.window_start < EXCLUDED.window_start
        THEN 1 ELSE bucket.attempts + 1 END
    WHERE bucket.window_start < EXCLUDED.window_start OR bucket.attempts < ?
    RETURNING key
  `,
    [key, key, limit]
  );
  return rows.length > 0;
}
