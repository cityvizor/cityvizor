import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { Response } from "express";
import { performance } from "perf_hooks";
import { db } from "../../db";
import { UserRecord } from "../../schema";

const maxAttempts = 10;
const fallbackHash = bcrypt.hashSync(randomBytes(32).toString("hex"), 10);
const activeWindow =
  "login_attempt_window > CURRENT_TIMESTAMP - interval '10 minutes'";

const burst = 6;
const attemptsPerSecond = 4;
const maxConcurrentAttempts = 2;
let budget = burst;
let lastRefill = performance.now();
let activeAttempts = 0;

export async function withPasswordAttempt(
  res: Response,
  action: () => Promise<Response>
) {
  const result = await runPasswordAttempt(action);
  return result === "busy"
    ? res.set("Retry-After", "1").sendStatus(429)
    : result;
}

export async function runPasswordAttempt<T>(action: () => Promise<T>) {
  const now = performance.now();
  budget = Math.min(
    burst,
    budget + ((now - lastRefill) / 1000) * attemptsPerSecond
  );
  lastRefill = now;
  if (budget < 1 || activeAttempts >= maxConcurrentAttempts)
    return "busy" as const;
  budget -= 1;
  activeAttempts += 1;
  try {
    return await action();
  } finally {
    activeAttempts -= 1;
  }
}

export async function verifyPassword(
  account:
    | Pick<UserRecord, "login">
    | (Pick<UserRecord, "id" | "role"> & { accessVersion: number | undefined }),
  password: string,
  requireUnlinked = false
) {
  // Reserve the attempt before comparing passwords, across all API replicas.
  const [user] = await db<UserRecord>("app.users")
    .where(account)
    .whereNull("disabledAt")
    .modify(query => {
      if (requireUnlinked) query.whereNull("authUserId");
    })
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

  const matches = await bcrypt.compare(
    password,
    user?.password || fallbackHash
  );
  return user?.password && matches ? user : undefined;
}
