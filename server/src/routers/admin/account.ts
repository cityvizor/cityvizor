import express from "express";
import acl from "express-dynacl";
import bcrypt from "bcryptjs";
import { db } from "../../db";
import { UserRecord } from "../../schema";
import { AuthRuntime } from "../../auth/runtime";
import { verifyCurrentPassword } from "../../auth/credentials";
import { reserveInvitationAttempt } from "../../auth/invitations";
import { UserToken } from "../../schema/user";
import {
  verifyPassword,
  withPasswordAttempt,
} from "../account/password-attempts";

const router = express.Router();
const accountFields = ["id", "login", "name", "email"] as const;

export const AdminAccountRouter = router;

router.use(acl("account:manage-self"));
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function accountScope({ id, accessVersion }: UserToken) {
  return { id, accessVersion, role: "profile-admin" };
}

router.get("/", async (req, res) => {
  const account = await db<UserRecord>("app.users")
    .where(accountScope(req.user))
    .whereNull("disabledAt")
    .select(...accountFields)
    .first();
  return account ? res.json(account) : res.sendStatus(403);
});

router.patch("/", async (req, res) => {
  const body: unknown = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body))
    return res.sendStatus(400);

  const fields = Object.keys(body);
  if (!fields.length || fields.some(key => !["name", "email"].includes(key)))
    return res.sendStatus(400);

  const { name, email } = body as Record<string, unknown>;
  if (
    (name !== undefined && typeof name !== "string") ||
    (email !== undefined && typeof email !== "string")
  )
    return res.sendStatus(400);

  const [account] = await db<UserRecord>("app.users")
    .where(accountScope(req.user))
    .whereNull("disabledAt")
    .update({ name, email })
    .returning([...accountFields]);

  return account ? res.json(account) : res.sendStatus(403);
});

router.patch("/password", async (req, res) => {
  // React changes the credential through Better Auth.
  if (req.csrfToken) return res.sendStatus(403);
  const { currentPassword, password } = req.body ?? {};
  if (
    typeof currentPassword !== "string" ||
    !currentPassword ||
    typeof password !== "string" ||
    !password ||
    Buffer.byteLength(password) > 72
  )
    return res.sendStatus(400);

  return withPasswordAttempt(res, async () => {
    const scope = accountScope(req.user);
    if (!(await verifyPassword(scope, currentPassword, true)))
      return res.status(422).send("Current password could not be verified.");

    const passwordHash = await bcrypt.hash(password, 10);
    const updated = await db<UserRecord>("app.users")
      .where(scope)
      .whereNull("disabledAt")
      .whereNull("authUserId")
      .update({
        password: passwordHash,
        accessVersion: db.raw("access_version + 1"),
        loginAttempts: 0,
        loginAttemptWindow: null,
      });
    return res.sendStatus(updated ? 204 : 403);
  });
});

router.delete("/", async (req, res) => {
  const { currentPassword } = req.body ?? {};
  if (typeof currentPassword !== "string" || !currentPassword)
    return res.sendStatus(400);

  const scope = accountScope(req.user);
  if (req.csrfToken) {
    const auth: AuthRuntime | undefined = req.app.locals.authRuntime;
    const { authUserId, sessionId } = res.locals;
    if (!auth || !authUserId || !sessionId) return res.sendStatus(403);
    if (currentPassword.length > 128) return res.sendStatus(400);
    return withPasswordAttempt(res, async () => {
      if (!(await reserveInvitationAttempt("delete-account:" + authUserId, 5)))
        return res.set("Retry-After", "60").sendStatus(429);
      if (!(await verifyCurrentPassword(auth, authUserId, currentPassword)))
        return res.status(422).send("Current password could not be verified.");

      const status = await db.transaction(async trx => {
        const { rows } = await trx.raw(
          "SELECT cityvizor_auth.try_identity_lock(?) AS acquired",
          [authUserId]
        );
        if (!rows[0].acquired) return 409;
        const account = trx<UserRecord>("app.users")
          .where({ ...scope, authUserId })
          .whereNull("disabledAt");
        if (!(await account.clone().forUpdate().first("id"))) return 403;
        const session = await trx("cityvizor_auth.session")
          .where({ id: sessionId })
          .whereRaw('"userId" = ? AND "expiresAt" > clock_timestamp()', [
            authUserId,
          ])
          .first("id");
        if (!session) return 403;
        await account.delete();
        return 204;
      });
      return res.sendStatus(status);
    });
  }

  return withPasswordAttempt(res, async () => {
    if (!(await verifyPassword(scope, currentPassword, true)))
      return res.status(422).send("Current password could not be verified.");

    const deleted = await db<UserRecord>("app.users")
      .where(scope)
      .whereNull("disabledAt")
      .whereNull("authUserId")
      .delete();
    return res.sendStatus(deleted ? 204 : 403);
  });
});
