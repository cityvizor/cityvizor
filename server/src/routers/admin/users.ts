import express, { ErrorRequestHandler } from "express";

import bcrypt from "bcryptjs";
import { Knex } from "knex";

import { db } from "../../db";
import { isFeatureEnabled, REACT_ADMIN_FEATURE } from "../../feature-flags";
import { UserRecord, UserProfileRecord } from "../../schema";
import { revokePendingInvitations } from "../../auth/invitations";

import acl from "express-dynacl";

const router = express.Router();
const lastAdminError =
  "At least one administrator with login credentials must remain.";

export const AdminUsersRouter = router;

router.use(acl("users:manage"));

router.param("user", (req, res, next, value) =>
  /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647
    ? next()
    : res.sendStatus(400)
);

router.get("/", async (req, res, next) => {
  try {
    const users: UserRecord[] = await db<UserRecord>("app.users").select(
      "id",
      "role",
      "login",
      "name",
      "email",
      "lastLogin",
      "disabledAt"
    );
    const profileAdmins = users.filter(user => user.role === "profile-admin");
    const assignments = profileAdmins.length
      ? await db<UserProfileRecord & { id: number; name: string }>(
          "app.user_profiles AS up"
        )
          .join("app.profiles AS p", "p.id", "up.profileId")
          .select("up.userId", "p.id", "p.name")
          .whereIn(
            "up.userId",
            profileAdmins.map(user => user.id)
          )
          .orderBy("p.name")
          .orderBy("p.id")
      : [];
    const byUser = new Map<number, { id: number; name: string }[]>();
    for (const assignment of assignments) {
      const profiles = byUser.get(assignment.userId) || [];
      profiles.push({ id: assignment.id, name: assignment.name });
      byUser.set(assignment.userId, profiles);
    }
    return res.json(
      users.map(user => ({
        ...user,
        managedProfiles: byUser.get(user.id) || [],
      }))
    );
  } catch (error) {
    return next(error);
  }
});

router.get("/check-login/:login", async (req, res) => {
  if (!req.params.login) return res.sendStatus(400);
  const login = await db<UserRecord>("app.users")
    .where({ login: req.params.login })
    .select("login")
    .first();
  return res.json(!!login);
});

router.get("/:user", async (req, res) => {
  const user = await db("app.users")
    .select(
      "id",
      "login",
      "role",
      "name",
      "email",
      "lastLogin",
      "disabledAt",
      db.raw("auth_user_id IS NULL AND password IS NULL AS can_invite"),
      db.raw(`(password IS NOT NULL OR auth_user_id IS NOT NULL) AND NOT EXISTS (
        SELECT 1 FROM cityvizor_auth."user" a WHERE a.id = auth_user_id AND a."emailVerified"
      ) AS can_recover`)
    )
    .where("id", req.params.user)
    .first();

  if (!user) return res.sendStatus(404);

  const managedProfiles: UserProfileRecord[] | undefined =
    await db<UserProfileRecord>("app.user_profiles as up")
      .select("p.id as id", "p.name as name")
      .leftJoin("app.profiles as p", { "up.profileId": "p.id" })
      .where({ userId: user.id });

  return res.json({
    id: user.id,
    login: user.login,
    role: user.role,
    name: user.name,
    email: user.email,
    lastLogin: user.lastLogin,
    disabledAt: user.disabledAt,
    canInvite: user.canInvite,
    canRecover: user.canRecover && user.id !== req.user.id,
    managedProfiles,
  });
});

function validProfileIds(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every(id => Number.isInteger(id) && id > 0 && id <= 2147483647) &&
    value.length === new Set(value).size
  );
}

function validUserFields(body: unknown, create: boolean) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const fields = body as Record<string, unknown>;
  const keys = Object.keys(fields);
  if (
    !keys.length ||
    keys.some(
      key =>
        ![
          "login",
          "name",
          "email",
          "role",
          "password",
          "managedProfiles",
        ].includes(key)
    )
  )
    return false;

  const { login, name, email, role, password, managedProfiles } = fields;
  return (
    ((login === undefined && !create) ||
      (typeof login === "string" && !!login.trim())) &&
    (name == null || typeof name === "string") &&
    (email == null || typeof email === "string") &&
    (role == null || role === "admin" || role === "profile-admin") &&
    (password === undefined ||
      (typeof password === "string" &&
        password.length > 0 &&
        Buffer.byteLength(password) <= 72)) &&
    (managedProfiles === undefined || validProfileIds(managedProfiles))
  );
}

async function replaceProfiles(
  trx: Knex.Transaction,
  userId: number,
  profileIds: number[]
) {
  await trx("app.user_profiles").where({ userId }).delete();
  if (profileIds.length) {
    await trx("app.user_profiles").insert(
      profileIds.map(profileId => ({ userId, profileId }))
    );
  }
}

async function mayRemoveAdmin(trx: Knex.Transaction, id: number) {
  const admins = await trx<UserRecord>("app.users")
    .select("id", "authUserId", "login", "password")
    .where({ role: "admin" })
    .whereNull("disabledAt")
    .orderBy("id")
    .forUpdate();
  const target = admins.find(admin => admin.id === id);
  if (!target) return true;
  const reactAdmin = await isFeatureEnabled(REACT_ADMIN_FEATURE, trx);
  const active = await trx.raw<{ rows: { id: string }[] }>(
    `SELECT "userId" AS id FROM cityvizor_auth.account
      WHERE "providerId" = 'credential' AND password <> '' AND "userId" = ANY (?::text[])`,
    [admins.map(admin => admin.authUserId).filter(Boolean)]
  );
  const ids = new Set(active.rows.map(row => row.id));
  const usable = (admin: typeof target) =>
    Boolean(admin.login && admin.password) ||
    (reactAdmin && ids.has(admin.authUserId || ""));
  return admins.some(
    admin => admin.id !== id && (!usable(target) || usable(admin))
  );
}

router.post("/", async (req, res) => {
  if (!validUserFields(req.body, true)) return res.sendStatus(400);
  const { login, name, email, role, password, managedProfiles } = req.body;
  if (req.csrfToken || (await isFeatureEnabled(REACT_ADMIN_FEATURE)))
    return res.sendStatus(403);
  const hash =
    password === undefined ? undefined : await bcrypt.hash(password, 10);

  const id = await db.transaction(async trx => {
    const [user] = await trx("app.users").insert(
      { login, name, email, role, password: hash },
      ["id"]
    );
    if (managedProfiles?.length)
      await replaceProfiles(trx, user.id, managedProfiles);
    return user.id;
  });

  res.location("/users/" + id);
  return res.sendStatus(201);
});

router.patch("/:user", async (req, res) => {
  if (!validUserFields(req.body, false)) return res.sendStatus(400);
  const id = Number(req.params.user);
  const { login, name, email, role, password, managedProfiles } = req.body;
  if (
    password !== undefined &&
    (req.csrfToken || (await isFeatureEnabled(REACT_ADMIN_FEATURE)))
  )
    return res.sendStatus(403);
  const hash =
    password === undefined ? undefined : await bcrypt.hash(password, 10);

  const status = await db.transaction(async trx => {
    if (
      role !== undefined &&
      role !== "admin" &&
      !(await mayRemoveAdmin(trx, id))
    )
      return 409;

    const account = trx<UserRecord>("app.users").where({ id });
    const existing = await account
      .clone()
      .select("id", "authUserId", "login")
      .forUpdate()
      .first();
    if (!existing) return 404;
    if (password !== undefined && existing.authUserId) return 403;
    if (
      login !== undefined &&
      login !== existing.login &&
      (existing.authUserId ||
        (await isFeatureEnabled(REACT_ADMIN_FEATURE, trx)))
    )
      return 403;

    if ([login, name, email, role, hash].some(value => value !== undefined)) {
      await account.update({
        login,
        name,
        email,
        role,
        password: hash,
        ...(hash === undefined
          ? {}
          : {
              accessVersion: trx.raw("access_version + 1"),
              loginAttempts: 0,
              loginAttemptWindow: null,
            }),
      });
    }
    if (managedProfiles !== undefined)
      await replaceProfiles(trx, id, managedProfiles);
    return 204;
  });

  if (status === 409) return res.status(409).send(lastAdminError);
  return res.sendStatus(status);
});

router.patch("/:user/status", async (req, res) => {
  const { disabled } = req.body ?? {};
  if (typeof disabled !== "boolean") return res.sendStatus(400);

  const id = Number(req.params.user);
  const outcome = await db.transaction(async trx => {
    const account = trx<UserRecord>("app.users").where({ id });
    const initial = await account.clone().first("authUserId");
    if (!initial) return { status: 404 };

    // Take the identity lock before row locks, matching the authentication paths.
    if (initial.authUserId) {
      const { rows } = await trx.raw(
        "SELECT cityvizor_auth.try_identity_lock(?) AS acquired",
        [initial.authUserId]
      );
      if (!rows[0].acquired) return { status: 409, code: "ACCOUNT_BUSY" };
    }

    if (disabled && !(await mayRemoveAdmin(trx, id)))
      return { status: 409, code: "LAST_ADMIN" };
    const target = await account
      .clone()
      .forUpdate()
      .first("authUserId", "disabledAt");
    if (!target) return { status: 404 };
    if (target.authUserId !== initial.authUserId)
      return { status: 409, code: "ACCOUNT_BUSY" };
    if (Boolean(target.disabledAt) === disabled) return { status: 204 };

    // Record the acting admin before the access version trigger revokes recovery links.
    if (disabled) await revokePendingInvitations(trx, req.user.id, id);
    await account.update({
      disabledAt: disabled ? trx.fn.now() : null,
      accessVersion: trx.raw("access_version + 1"),
      loginAttempts: 0,
      loginAttemptWindow: null,
    });
    if (disabled && target.authUserId) {
      await trx("cityvizor_auth.session")
        .whereRaw('"userId" = ?', [target.authUserId])
        .delete();
      await trx("cityvizor_auth.verification")
        .where({ value: target.authUserId })
        .delete();
    }
    return { status: 204 };
  });

  if (outcome.code)
    return res.status(outcome.status).json({ code: outcome.code });
  return res.sendStatus(outcome.status);
});

router.delete("/:user", async (req, res) => {
  const id = Number(req.params.user);
  const status = await db.transaction(async trx => {
    if (!(await mayRemoveAdmin(trx, id))) return 409;
    await trx("app.users").where({ id }).delete();
    return 204;
  });
  if (status === 409) return res.status(409).send(lastAdminError);
  return res.sendStatus(status);
});

router.get("/:user/profiles", async (req, res) => {
  const profiles = await db<UserProfileRecord>("app.user_profiles")
    .select("profileId")
    .where("userId", req.params.user)
    .then(results => results.map(profile => profile.profileId));
  res.json(profiles);
});

router.put("/:user/profiles", async (req, res) => {
  if (!validProfileIds(req.body)) return res.sendStatus(400);
  const id = Number(req.params.user);
  const status = await db.transaction(async trx => {
    const user = await trx("app.users")
      .where({ id })
      .select("id")
      .forUpdate()
      .first();
    if (!user) return 404;
    await replaceProfiles(trx, id, req.body);
    return 204;
  });
  return res.sendStatus(status);
});

const handleWriteError: ErrorRequestHandler = (error, req, res, next) => {
  if (error.code === "23503") return res.status(400).send("Unknown profile.");
  if (error.code === "23505")
    return res.status(409).send("Login already exists.");
  return next(error);
};
router.use(handleWriteError);
