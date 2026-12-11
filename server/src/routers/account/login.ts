import express, { Response } from "express";
import jwt from "jsonwebtoken";
import acl from "express-dynacl";

import config from "../../config";
import { db } from "../../db";
import { loadUser } from "../../middleware/request-user";
import { UserRecord } from "../../schema";
import { UserToken } from "../../schema/user";
import { verifyPassword, withPasswordAttempt } from "./password-attempts";

const router = express.Router();
export const AccountLoginRouter = router;

const loginError = "Invalid login or password.";

function createToken(user: UserToken): string {
  return jwt.sign(user, config.jwt.secret, { expiresIn: "1 day" });
}

router.post("/", acl("login:login"), async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string")
    return res.sendStatus(400);

  return withPasswordAttempt(res, () => signIn(username, password, res));
});

async function signIn(username: string, password: string, res: Response) {
  const user = await verifyPassword({ login: username }, password);
  if (!user) return res.status(401).send(loginError);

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
