import { createHash, randomInt } from "crypto";
import express from "express";
import { db } from "../../db";
import { AuthRuntime } from "../../auth/runtime";
import {
  reserveInvitationAttempt,
  revokePendingInvitations,
} from "../../auth/invitations";
import { validEmail, verifyCurrentPassword } from "../../auth/credentials";

const digest = (code: string) =>
  createHash("sha256").update(code).digest("hex");

// A historical contact may be shared or stale. Bind a confirmed address to
// the signed-in identity only after checking both password and mailbox.
export function recoveryEmailRouter(auth: AuthRuntime) {
  const router = express.Router();
  router.post(
    "/api/account/recovery-email",
    express.json({ limit: "4kb" }),
    async (req, res) => {
      const { authUserId, sessionId } = res.locals;
      if (!req.csrfToken || !authUserId || req.user.email)
        return res.sendStatus(403);
      const { password, code, email: address } = req.body ?? {};
      if (!(await reserveInvitationAttempt("recovery:" + authUserId, 5)))
        return res.sendStatus(429);
      if (typeof code === "string") {
        const status = await db.transaction(async trx => {
          // Follow the same lock order as recovery acceptance and serialize with issuance.
          const { rows } = await trx.raw(
            "SELECT cityvizor_auth.try_identity_lock(?) AS acquired",
            [authUserId]
          );
          if (!rows[0].acquired) return 409;
          const account = await trx("app.users")
            .where({ id: req.user.id, authUserId })
            .whereNull("disabledAt")
            .forUpdate()
            .first("id");
          if (!account) return 403;
          const { rowCount } = await trx.raw(
            `
              UPDATE cityvizor_auth."user" u SET email=p.email,"emailVerified"=true,"updatedAt"=now()
              FROM cityvizor_auth.recovery_email p JOIN cityvizor_auth.session s ON s.id=p.session_id
              WHERE s."userId"=u.id AND u.id=? AND NOT u."emailVerified"
                AND s.id=? AND s."expiresAt">clock_timestamp() AND p.expires_at>clock_timestamp() AND p.digest=?
                AND NOT EXISTS(SELECT 1 FROM app.users WHERE lower(login)=p.email AND auth_user_id IS DISTINCT FROM u.id)
            `,
            [authUserId, sessionId, digest(code)]
          );
          if (!rowCount) return 400;
          await revokePendingInvitations(trx, account.id, account.id);
          return 204;
        });
        return res.sendStatus(status);
      }
      const email =
        typeof address === "string" ? address.trim().toLowerCase() : "";
      if (
        !validEmail(email) ||
        typeof password !== "string" ||
        password.length > 128
      )
        return res.sendStatus(400);
      if (!(await verifyCurrentPassword(auth, authUserId, password)))
        return res.sendStatus(403);
      const value = String(randomInt(10000000, 100000000));
      await db("cityvizor_auth.recovery_email")
        .insert({
          sessionId,
          email,
          digest: digest(value),
          expiresAt: db.raw("now()+interval '15 minutes'"),
        })
        .onConflict("sessionId")
        .merge();
      return res.sendStatus(
        (await auth.sendRecoveryCode(email, value)) ? 204 : 502
      );
    }
  );
  router.use(((error, req, res, next) => {
    if (error.code === "23505" || error.code === "23503")
      return res.sendStatus(409);
    if (res.headersSent) return next(error);
    return res.sendStatus(
      [400, 413, 415].includes(error.status) ? error.status : 500
    );
  }) as express.ErrorRequestHandler);
  return router;
}
