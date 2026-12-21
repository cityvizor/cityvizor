import { randomBytes } from "node:crypto";
import { createOTP } from "@better-auth/utils/otp";
import {
  symmetricDecrypt,
  symmetricEncrypt,
  verifyPassword,
} from "better-auth/crypto";

async function newBackupCodes(secretConfig) {
  const backupCodes = Array.from({ length: 10 }, () =>
    randomBytes(8).toString("hex")
  );
  const encrypted = await symmetricEncrypt({
    key: secretConfig,
    data: JSON.stringify(backupCodes),
  });
  return { backupCodes, encrypted };
}

export async function rotateTotp(client, auth, request, path, session) {
  const body = await request.json().catch(() => null);
  const userId = session.user.id;
  const sessionId = session.session.id;
  const { secretConfig } = await auth.$context;

  if (path !== "/two-factor/confirm-totp-rotation") {
    if (typeof body?.password !== "string" || body.password.length > 128)
      return Response.json({ code: "INVALID_PASSWORD" }, { status: 400 });
    const {
      rows: [credential],
    } = await client.query(
      'SELECT password FROM cityvizor_auth.account WHERE "userId" = $1 AND "providerId" = $2',
      [userId, "credential"]
    );
    if (
      !credential?.password ||
      !(await verifyPassword({
        hash: credential.password,
        password: body.password,
      }))
    )
      return Response.json({ code: "INVALID_PASSWORD" }, { status: 403 });

    if (path === "/two-factor/generate-backup-codes") {
      const { backupCodes, encrypted } = await newBackupCodes(secretConfig);
      const updated = await client.query(
        'UPDATE cityvizor_auth."twoFactor" SET "backupCodes" = $2 WHERE "userId" = $1 AND verified',
        [userId, encrypted]
      );
      if (!updated.rowCount)
        return Response.json({ code: "FACTOR_UNAVAILABLE" }, { status: 409 });
      await client.query(
        'UPDATE cityvizor_auth."user" SET recovery_tested_at = NULL WHERE id = $1',
        [userId]
      );
      return Response.json({ status: true, backupCodes });
    }

    const secret = randomBytes(24).toString("base64url");
    const encrypted = await symmetricEncrypt({
      key: secretConfig,
      data: secret,
    });
    await client.query(
      `INSERT INTO cityvizor_auth.pending_totp_rotation (user_id, session_id, secret, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')
       ON CONFLICT (user_id) DO UPDATE SET
         session_id = EXCLUDED.session_id, secret = EXCLUDED.secret,
         expires_at = EXCLUDED.expires_at, attempts = 0`,
      [userId, sessionId, encrypted]
    );
    return Response.json({
      totpURI: createOTP(secret).url("Cityvizor", session.user.email),
    });
  }

  if (typeof body?.code !== "string" || !/^\d{6}$/.test(body.code))
    return Response.json({ code: "INVALID_CODE" }, { status: 400 });

  const {
    rows: [pending],
  } = await client.query(
    `UPDATE cityvizor_auth.pending_totp_rotation SET attempts = attempts + 1
     WHERE user_id = $1 AND session_id = $2 AND expires_at > clock_timestamp() AND attempts < 5
     RETURNING secret`,
    [userId, sessionId]
  );
  if (!pending)
    return Response.json({ code: "ROTATION_EXPIRED" }, { status: 410 });
  const secret = await symmetricDecrypt({
    key: secretConfig,
    data: pending.secret,
  });
  if (!(await createOTP(secret).verify(body.code)))
    return Response.json({ code: "INVALID_CODE" }, { status: 400 });

  const { backupCodes, encrypted } = await newBackupCodes(secretConfig);
  const updated = await client.query(
    `UPDATE cityvizor_auth."twoFactor" SET secret = $2, "backupCodes" = $3,
      "failedVerificationCount" = 0, "lockedUntil" = NULL
     WHERE "userId" = $1 AND verified`,
    [userId, pending.secret, encrypted]
  );
  if (!updated.rowCount)
    return Response.json({ code: "FACTOR_UNAVAILABLE" }, { status: 409 });
  await client.query(
    "DELETE FROM cityvizor_auth.pending_totp_rotation WHERE user_id = $1",
    [userId]
  );
  await client.query(
    'UPDATE cityvizor_auth."user" SET recovery_tested_at = NULL WHERE id = $1',
    [userId]
  );
  await client.query(
    'DELETE FROM cityvizor_auth.session WHERE "userId" = $1 AND id <> $2',
    [userId, sessionId]
  );
  return Response.json({ backupCodes });
}
