import express from "express";
import { AccountLoginRouter } from "./login";

const router = express.Router();

export const AccountRouter = router;

router.get("/me", (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!req.csrfToken || !req.user) return res.sendStatus(401);
  const { id, login, name, email, roles, managedProfiles } = req.user;
  return res.json({
    id,
    login,
    name,
    email,
    roles,
    managedProfiles,
    csrfToken: req.csrfToken,
    sessionMarker: res.locals.sessionMarker,
    mfaEnabled: res.locals.mfaEnabled === true,
  });
});

router.use(
  "/login",
  (req, res, next) => {
    if (req.csrfToken) return res.sendStatus(401);
    return next();
  },
  AccountLoginRouter
);
