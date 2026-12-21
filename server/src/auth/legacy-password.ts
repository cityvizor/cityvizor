import {
  runPasswordAttempt,
  verifyPassword,
} from "../routers/account/password-attempts";

export function checkLegacyPassword(
  username: string,
  password: string,
  migrating = false
) {
  return runPasswordAttempt(() =>
    verifyPassword({ login: username }, password, migrating)
  );
}
