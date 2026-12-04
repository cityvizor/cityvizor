import express, { Request } from "express";
import acl from "express-dynacl";
import { db } from "../../db";

export const AdminProfileSubprofilesSummaryRouter = express.Router({
  mergeParams: true,
});

AdminProfileSubprofilesSummaryRouter.get(
  "/",
  acl("profiles:read"),
  async (req: Request<{ profile: string }>, res, next) => {
    const id = Number(req.params.profile);
    if (
      !/^[1-9]\d*$/.test(req.params.profile) ||
      !Number.isSafeInteger(id) ||
      id > 2147483647
    )
      return res.sendStatus(400);
    try {
      if (!(await db("app.profiles").select("id").where("id", id).first()))
        return res.sendStatus(404);
      const year = new Date().getFullYear();
      // Pouze souhrn přímých dětí, bez zpřístupnění jejich administrace a importních údajů.
      const row = await db("app.profiles AS p")
        .leftJoin("app.years AS y", function () {
          this.on("y.profileId", "=", "p.id").andOnVal("y.year", year);
        })
        .where("p.parent", id)
        .select(
          db.raw(`
          COUNT(*)::int AS total,
          (COUNT(*) FILTER (WHERE p.type IN ('municipality', 'pbo')))::int AS budget_count,
          (COUNT(*) FILTER (WHERE p.type IN ('municipality', 'pbo') AND y.validity IS NOT NULL))::int AS with_data
        `)
        )
        .first();
      const total = Number(row.total);
      const budgetCount = Number(row.budgetCount);
      const withData = Number(row.withData);
      return res.json({
        year,
        total,
        budgetCount,
        withData,
        missingData: budgetCount - withData,
      });
    } catch (error) {
      return next(error);
    }
  }
);
