import express from "express";
import acl from "express-dynacl";
import bcrypt from "bcryptjs";
import { db } from "../../db";
import { UserRecord } from "../../schema";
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
    .update({ name, email })
    .returning([...accountFields]);

  return account ? res.json(account) : res.sendStatus(403);
});

router.patch("/password", async (req, res) => {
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
    if (!(await verifyPassword(scope, currentPassword)))
      return res.status(422).send("Current password could not be verified.");

    const passwordHash = await bcrypt.hash(password, 10);
    const updated = await db<UserRecord>("app.users")
      .where(scope)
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

  return withPasswordAttempt(res, async () => {
    const scope = accountScope(req.user);
    if (!(await verifyPassword(scope, currentPassword)))
      return res.status(422).send("Current password could not be verified.");

    const deleted = await db<UserRecord>("app.users").where(scope).delete();
    return res.sendStatus(deleted ? 204 : 403);
  });
});
