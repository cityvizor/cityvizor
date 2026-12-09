import express, { Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import acl from "express-dynacl";
import { randomBytes } from "crypto";
import { performance } from "perf_hooks";

import config from "../../config";
import { db } from "../../db";
import { loadUser } from "../../middleware/request-user";
import { UserRecord } from "../../schema";
import { UserToken } from "../../schema/user";

const router = express.Router();
export const AccountLoginRouter = router;

const loginError = "Invalid login or password.";
const maxAttempts = 10;
// Match the bcrypt cost used when setting an account password.
const fallbackHash = bcrypt.hashSync(randomBytes(32).toString("hex"), 10);
const activeWindow =
  "login_attempt_window > CURRENT_TIMESTAMP - interval '10 minutes'";

// Limit login work per API process independently of the submitted account.
const loginBurst = 6;
const loginsPerSecond = 4;
const maxConcurrentLogins = 2;
let loginBudget = loginBurst;
let lastRefill = performance.now();
let activeLogins = 0;

function reserveLogin(): boolean {
  const now = performance.now();
  loginBudget = Math.min(
    loginBurst,
    loginBudget + ((now - lastRefill) / 1000) * loginsPerSecond
  );
  lastRefill = now;
  if (loginBudget < 1 || activeLogins >= maxConcurrentLogins) return false;
  loginBudget -= 1;
  activeLogins += 1;
  return true;
}

function createToken(user: UserToken): string {
  return jwt.sign(user, config.jwt.secret, { expiresIn: "1 day" });
}

router.post("/", acl("login:login"), async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string")
    return res.sendStatus(400);

  if (!reserveLogin()) return res.set("Retry-After", "1").sendStatus(429);
  try {
    return await signIn(username, password, res);
  } finally {
    activeLogins -= 1;
  }
});

async function signIn(username: string, password: string, res: Response) {
  // Reserve the attempt before comparing passwords, across all API replicas.
  const [user] = await db<UserRecord>("app.users")
    .where({ login: username })
    .whereNotNull("password")
    .where(query =>
      query
        .whereNull("loginAttemptWindow")
        .orWhere(
          "loginAttemptWindow",
          "<=",
          db.raw("CURRENT_TIMESTAMP - interval '10 minutes'")
        )
        .orWhere("loginAttempts", "<", maxAttempts)
    )
    .update(
      {
        loginAttempts: db.raw(
          `CASE WHEN ${activeWindow} THEN login_attempts + 1 ELSE 1 END`
        ),
        loginAttemptWindow: db.raw(
          `CASE WHEN ${activeWindow} THEN login_attempt_window ELSE CURRENT_TIMESTAMP END`
        ),
      },
      ["id", "password", "accessVersion"]
    );

  const passwordMatches = await bcrypt.compare(
    password,
    user?.password || fallbackHash
  );
  if (!user?.password || !passwordMatches)
    return res.status(401).send(loginError);

  const updated = await db<UserRecord>("app.users")
    .where({ id: user.id, accessVersion: user.accessVersion })
    .update({
      lastLogin: db.fn.now(),
      loginAttempts: 0,
      loginAttemptWindow: null,
    });
  const identity = updated && (await loadUser(user.id, user.accessVersion));
  if (!identity) return res.status(401).send(loginError);
  return res.send(createToken(identity));
}

router.get("/renew", acl("login:renew"), (req, res) => {
  res.send(createToken(req.user));
});
