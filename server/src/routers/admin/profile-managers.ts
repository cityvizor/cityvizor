import express, { Request } from "express";
import acl from "express-dynacl";
import { db } from "../../db";

export const AdminProfileManagersRouter = express.Router({ mergeParams: true });

AdminProfileManagersRouter.get(
  "/",
  acl("profile-managers:list"),
  async (req: Request<{ profile: string }>, res, next) => {
    const id = Number(req.params.profile);
    if (
      !/^[1-9]\d*$/.test(req.params.profile) ||
      !Number.isSafeInteger(id) ||
      id > 2147483647
    )
      return res.sendStatus(400);
    try {
      const profile = await db("app.profiles")
        .select("id")
        .where("id", id)
        .first();
      if (!profile) return res.sendStatus(404);
      const managers = await db("app.users AS u")
        .select("u.id", "u.login", "u.name", "u.email", "u.role")
        .where("u.role", "profile-admin")
        .whereExists(
          db("app.user_profiles AS up")
            .select(db.raw("1"))
            .whereRaw("?? = ??", ["up.userId", "u.id"])
            .where("up.profileId", id)
        )
        .orderByRaw("lower(coalesce(nullif(??, ''), ??))", [
          "u.name",
          "u.login",
        ])
        .orderBy("u.id");
      return res.json(managers);
    } catch (error) {
      return next(error);
    }
  }
);
