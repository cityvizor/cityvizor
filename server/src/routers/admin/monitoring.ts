import express from "express";
import acl from "express-dynacl";
import { db } from "../../db";

export const AdminMonitoringRouter = express.Router();

// Nejnovější pokus pro každý profil/rok; následná úspěšná úloha odstraní starou chybu.
function latestImports() {
  return db("app.imports")
    .distinctOn("profileId", "year")
    .select("id")
    .orderBy("profileId")
    .orderBy("year")
    .orderBy("id", "desc");
}

function importRows() {
  return db("app.imports AS i").join(
    "app.profiles AS p",
    "p.id",
    "i.profileId"
  );
}
const summaryColumns = [
  "i.id",
  "i.profileId",
  "p.name AS profileName",
  "i.year",
  "i.status",
  "i.created",
  "i.started",
  "i.finished",
  "i.validity",
  "i.warningCount",
  "i.format",
];

AdminMonitoringRouter.get(
  "/overview",
  acl("admin-monitoring:read"),
  async (req, res, next) => {
    try {
      const year = new Date().getFullYear();
      const [missing, preparing, inactive, failed, recent] = await Promise.all([
        db("app.profiles AS p")
          .select("p.id", "p.name")
          .whereIn("p.type", ["municipality", "pbo"])
          .whereNotExists(
            db("app.years AS y")
              .select(db.raw("1"))
              .whereRaw("?? = ??", ["y.profileId", "p.id"])
              .where("y.year", year)
              .whereNotNull("y.validity")
          )
          .orderBy("p.name")
          .orderBy("p.id"),
        db("app.profiles")
          .select("id", "name")
          .where("status", "pending")
          .orderBy("name")
          .orderBy("id"),
        db("app.users")
          .select("id", "login", "name", "role", "lastLogin")
          .where(function () {
            this.whereNull("role")
              .orWhereNotIn("role", ["admin", "profile-admin"])
              .orWhereNull("lastLogin");
          })
          .orderBy("id"),
        importRows()
          .select(summaryColumns)
          .whereIn("i.id", latestImports())
          .where("i.status", "error")
          .orderBy("i.created", "desc")
          .orderBy("i.id", "desc"),
        importRows()
          .select(summaryColumns)
          .orderBy("i.created", "desc")
          .orderBy("i.id", "desc")
          .limit(6),
      ]);
      res.json({ year, missing, preparing, inactive, failed, recent });
    } catch (error) {
      return next(error);
    }
  }
);

AdminMonitoringRouter.get(
  "/imports",
  acl("admin-monitoring:read"),
  async (req, res, next) => {
    const {
      status = "all",
      page = "0",
      size = "25",
      latest = "false",
      q = "",
    } = req.query;
    if (
      typeof q !== "string" ||
      q.length > 200 ||
      typeof status !== "string" ||
      !["all", "error", "success", "running"].includes(status) ||
      typeof latest !== "string" ||
      !["true", "false"].includes(latest) ||
      typeof page !== "string" ||
      !/^\d+$/.test(page) ||
      !Number.isSafeInteger(Number(page)) ||
      Number(page) > 1000000 ||
      typeof size !== "string" ||
      !["25", "50", "100"].includes(size)
    )
      return res.sendStatus(400);
    try {
      const query = importRows();
      const name = q
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("cs")
        .replace(/[\\%_]/g, "\\$&");
      if (name)
        query.whereRaw("translate(lower(??), ?, ?) LIKE ?", [
          "p.name",
          "áčďéěíňóřšťúůýž",
          "acdeeinorstuuyz",
          `%${name}%`,
        ]);
      if (status === "running")
        query.whereIn("i.status", ["pending", "processing"]);
      else if (status !== "all") query.where("i.status", status);
      if (latest === "true") query.whereIn("i.id", latestImports());
      const count = await query.clone().count({ count: "i.id" }).first();
      const total = Number(count?.count ?? 0);
      const pageIndex = Math.min(
        Number(page),
        Math.max(0, Math.ceil(total / Number(size)) - 1)
      );
      const rows = await query
        .select(summaryColumns)
        .orderBy("i.created", "desc")
        .orderBy("i.id", "desc")
        .limit(Number(size))
        .offset(pageIndex * Number(size));
      return res.json({ rows, total, page: pageIndex });
    } catch (error) {
      return next(error);
    }
  }
);

AdminMonitoringRouter.get(
  "/imports/:id",
  acl("admin-monitoring:read"),
  async (req, res, next) => {
    if (
      !/^[1-9]\d*$/.test(req.params.id) ||
      !Number.isSafeInteger(Number(req.params.id))
    )
      return res.sendStatus(400);
    try {
      const row = await importRows()
        .select(...summaryColumns, "i.logs", "i.error")
        .where("i.id", Number(req.params.id))
        .first();
      if (!row) return res.sendStatus(404);
      return res.json(row);
    } catch (error) {
      return next(error);
    }
  }
);
