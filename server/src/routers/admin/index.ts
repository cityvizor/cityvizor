import { AdminProfileSubprofilesSummaryRouter } from "./profile-subprofiles-summary";
import express from "express";

import { AdminProfileYearsRouter } from "./profile-years";
import { AdminProfilesRouter } from "./profiles";
import { AdminUsersRouter } from "./users";
import { AdminAccountRouter } from "./account";
import { AdminProfileImportTokenRouter } from "./profile-import-token";
import { AdminProfileImportsRouter } from "./profile-imports";
import { AdminProfileManagersRouter } from "./profile-managers";
import { PboCategoriesRouter } from "./pbo-categories";
import { SectionRouter } from "./sections";

import { AdminMonitoringRouter } from "./monitoring";

const router = express.Router();

export const AdminRouter = router;

router.use(AdminMonitoringRouter);

/* PROFILES */
router.use("/profiles", AdminProfilesRouter);

router.use("/profiles/:profile/years", AdminProfileYearsRouter);

router.use("/profiles/:profile/import-token", AdminProfileImportTokenRouter);

router.use("/profiles/:profile/imports", AdminProfileImportsRouter);

router.use("/profiles/:profile/managers", AdminProfileManagersRouter);

router.use(
  "/profiles/:profile/subprofiles-summary",
  AdminProfileSubprofilesSummaryRouter
);

/* USERS */
router.use("/users", AdminUsersRouter);
router.use("/account", AdminAccountRouter);

/* SETTINGS OPTIONS */
router.use("/pbo-categories", PboCategoriesRouter);

router.use("/sections", SectionRouter);

/* FALLBACK */
router.use("**", (req, res) => res.sendStatus(404));
