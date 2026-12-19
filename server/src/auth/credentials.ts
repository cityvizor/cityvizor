import type { AuthRuntime } from "./runtime";
import { randomUUID } from "crypto";
import { Knex } from "knex";
import { db } from "../db";
import { UserRecord } from "../schema";
import { checkLegacyPassword } from "./legacy-password";

const internalDomain = "@login.invalid";
type LoginEmail = `${string}@${string}`;
type LoginResult = LoginEmail | "busy" | "upgrade" | undefined;

// Better Auth validates the address. Here we only distinguish it from login statuses.
const isLoginEmail = (value: string): value is LoginEmail =>
  value.includes("@");

// Keep invitation addresses compatible with Better Auth's email validation.
const emailPattern =
  /^(?:[a-z0-9_'+-]+\.)*[a-z0-9_'+-]*[a-z0-9_+-]@(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/;
export const validEmail = (email: string): boolean =>
  email.length <= 254 &&
  emailPattern.test(email) &&
  !email.endsWith(internalDomain);

export async function verifyCurrentPassword(
  auth: AuthRuntime,
  authUserId: string,
  password: unknown
): Promise<boolean> {
  if (!authUserId || typeof password !== "string" || password.length > 128)
    return false;
  const account = await db("cityvizor_auth.account")
    .whereRaw('"userId" = ? AND "providerId" = ?', [authUserId, "credential"])
    .first("password");
  return (
    !!account?.password &&
    auth.verifyPassword({ hash: account.password, password })
  );
}

export async function linkCredential(
  trx: Knex.Transaction,
  target: Pick<UserRecord, "id" | "login" | "name">,
  email: string,
  passwordHash: string,
  { verified, retireLegacy }: { verified: boolean; retireLegacy: boolean }
): Promise<string | undefined> {
  // Match the pinned Better Auth credential schema while sharing the Cityvizor transaction.
  const authId = randomUUID();
  const { rows } = await trx.raw<{ rows: { id: string }[] }>(
    `
      INSERT INTO cityvizor_auth."user" (id, name, email, "emailVerified")
      VALUES (?, ?, ?, ?)
      ON CONFLICT (email) DO NOTHING RETURNING id
    `,
    [authId, target.name?.trim() || target.login || email, email, verified]
  );
  if (!rows.length) return;
  await trx.raw(
    `
      INSERT INTO cityvizor_auth.account (id, "userId", "accountId", "providerId", password)
      VALUES (?, ?, ?, 'credential', ?)
    `,
    [randomUUID(), authId, authId, passwordHash]
  );
  await trx("app.users")
    .where({ id: target.id })
    .update({
      authUserId: authId,
      loginAttempts: 0,
      loginAttemptWindow: null,
      ...(retireLegacy && {
        password: null,
        accessVersion: trx.raw("access_version + 1"),
      }),
    });

  return authId;
}

// Resolve the exact, case-sensitive Cityvizor login before trying a verified email.
// Never infer mailbox ownership from the contact field of a historical account.
export async function resolveLogin(
  login: string,
  password: string,
  hash: (value: string) => Promise<string>,
  replacement?: string
): Promise<LoginResult> {
  const account = await db("app.users as u")
    .leftJoin("cityvizor_auth.user as a", "a.id", "u.authUserId")
    .where("u.login", login)
    .first("u.id", "a.email", db.raw("u.password IS NOT NULL as legacy"));
  const exceedsBcryptLimit = Buffer.byteLength(password) > 72;
  if (replacement && !exceedsBcryptLimit) return;
  if (!account) {
    const email = login.toLowerCase();
    if (replacement || email.endsWith(internalDomain)) return;
    return isLoginEmail(email) ? email : undefined;
  }
  if (account.email) return replacement ? undefined : account.email;
  if (!account.legacy || !password) return;
  const checked = await checkLegacyPassword(login, password, true);
  if (checked === "busy") return checked;
  if (!checked || checked.id !== account.id) return;
  // bcrypt authenticates only the first 72 bytes. Never adopt the unchecked suffix.
  if (exceedsBcryptLimit && !replacement) return "upgrade";
  const passwordHash = await hash(replacement ?? password);
  return db.transaction(async trx => {
    const target = await trx<UserRecord>("app.users")
      .where({
        id: checked.id,
        login,
        accessVersion: checked.accessVersion,
        password: checked.password,
      })
      .whereNull("disabledAt")
      .forUpdate()
      .first();
    if (!target) return;
    if (target.authUserId) {
      if (replacement) return;
      const user = await trx<{ id: string; email: LoginEmail }>(
        "cityvizor_auth.user"
      )
        .where({ id: target.authUserId })
        .first("email");
      return user?.email;
    }
    const alias: LoginEmail = `${randomUUID()}${internalDomain}`;
    const linked = await linkCredential(trx, target, alias, passwordHash, {
      verified: false,
      retireLegacy: !!replacement,
    });
    return linked ? alias : undefined;
  });
}
