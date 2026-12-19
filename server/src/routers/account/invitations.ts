import {
  validEmail,
  verifyCurrentPassword,
  resolveLogin,
} from "../../auth/credentials";
import express, { ErrorRequestHandler } from "express";
import acl from "express-dynacl";
import { passwordLimits, AuthRuntime } from "../../auth/runtime";
import {
  acceptInvitation,
  getInvitation,
  issueInvitation,
  recordInvitationDelivery,
  reserveInvitationAttempt,
  revokeInvitation,
} from "../../auth/invitations";
import { isFeatureEnabled, REACT_ADMIN_FEATURE } from "../../feature-flags";

const adminPath = "/api/admin/users/:user/invitation";
const json = express.json({ limit: "8kb" });

function validRecipient(
  name: unknown,
  role: unknown,
  profiles: unknown
): boolean {
  if (typeof name !== "string" || !Array.isArray(profiles)) return false;
  if (role === "admin") return profiles.length === 0;
  if (role !== "profile-admin") return false;
  return (
    profiles.every(
      id => Number.isSafeInteger(id) && id > 0 && id <= 2147483647
    ) && new Set(profiles).size === profiles.length
  );
}

export function createInvitationRouter(auth: AuthRuntime): express.Router {
  const router = express.Router();
  router.param("user", (req, res, next, value) =>
    /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647
      ? next()
      : res.sendStatus(400)
  );
  const send: express.RequestHandler = async (req, res) => {
    if (!req.csrfToken) return res.sendStatus(403);
    const { name, role, managedProfiles, email: address } = req.body ?? {};
    const email =
      typeof address === "string" ? address.trim().toLowerCase() : "";
    if (!validEmail(email)) return res.sendStatus(400);
    if (!req.params.user && !validRecipient(name, role, managedProfiles))
      return res.sendStatus(400);
    if (!(await reserveInvitationAttempt(`issue:${req.user.id}`, 30)))
      return res.set("Retry-After", "60").sendStatus(429);
    const recovery = req.body.recovery === true;
    if (recovery) {
      if (!req.params.user) return res.sendStatus(403);
      const confirmed = await verifyCurrentPassword(
        auth,
        res.locals.authUserId,
        req.body.password
      );
      if (!confirmed) return res.sendStatus(403);
    }
    const recipient = req.params.user
      ? Number(req.params.user)
      : { name: name.trim(), role, managedProfiles };
    const result = await issueInvitation(
      req.user.id,
      email,
      recipient,
      recovery
    );
    if (result.status !== 201) return res.sendStatus(result.status);
    const sent = await auth.sendInvitation(email, result.token, recovery);
    await recordInvitationDelivery(result.id, sent);
    return res.status(201).json({
      userId: result.userId,
      deliveryStatus: sent ? "sent" : "failed",
    });
  };
  router.post("/api/admin/users/invitations", acl("users:manage"), json, send);
  router
    .route(adminPath)
    .all(acl("users:manage"), (req, res, next) => {
      if (!req.csrfToken) return res.sendStatus(403);
      res.set("Cache-Control", "no-store");
      if (
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        req.get("Origin") !== auth.origin
      )
        return res.sendStatus(403);
      return next();
    })
    .get(async (req, res) =>
      res.json((await getInvitation(Number(req.params.user))) ?? null)
    )
    .post(json, send)
    .delete(async (req, res) => {
      const { id } = req.query;
      if (
        typeof id !== "string" ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
      )
        return res.sendStatus(400);
      return res.sendStatus(
        await revokeInvitation(req.user.id, Number(req.params.user), id)
      );
    });

  router.use(handleError);
  return router;
}

export function createInvitationAcceptanceRouter(
  auth: AuthRuntime
): express.Router {
  const router = express.Router();
  const upgradePath = "/api/account/upgrade-password";
  router.post(
    [upgradePath, "/api/account/invitations/accept"],
    json,
    async (req, res) => {
      res.set({
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });
      if (req.get("Origin") !== auth.origin) return res.sendStatus(403);
      if (!(await isFeatureEnabled(REACT_ADMIN_FEATURE)))
        return res.sendStatus(404);
      const { token, password } = req.body ?? {};
      if (
        typeof password !== "string" ||
        password.length < passwordLimits.minPasswordLength ||
        password.length > passwordLimits.maxPasswordLength
      )
        return res.sendStatus(400);
      if (
        !(await reserveInvitationAttempt(
          `accept:${auth.clientIp(req) ?? "unknown"}`,
          10
        ))
      )
        return res.set("Retry-After", "60").sendStatus(429);
      if (req.path === upgradePath) {
        const { username, currentPassword } = req.body;
        if (
          typeof username !== "string" ||
          typeof currentPassword !== "string" ||
          Buffer.byteLength(currentPassword) <= 72
        )
          return res.sendStatus(400);
        const result = await resolveLogin(
          username,
          currentPassword,
          auth.hashPassword,
          password
        );
        if (result === "busy") return res.sendStatus(429);
        return res.sendStatus(result ? 204 : 403);
      }
      if (typeof token !== "string" || !/^[\w-]{43}$/.test(token))
        return res.sendStatus(400);
      return res.sendStatus(
        await acceptInvitation(token, password, auth.hashPassword)
      );
    }
  );

  router.use(handleError);
  return router;
}

const handleError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === "23503") return res.sendStatus(400);
  if (error.code === "23505") return res.sendStatus(409);
  if ([400, 413, 415].includes(error.status))
    return res.sendStatus(error.status);
  // Knex errors can contain credential hashes and contact details.
  console.error("[AUTH] Invitation operation failed.");
  return res.sendStatus(500);
};
