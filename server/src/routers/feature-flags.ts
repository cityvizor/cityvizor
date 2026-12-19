import express from "express";
import {
  getFeatureFlags,
  isFeatureEnabled,
  REACT_ADMIN_FEATURE,
} from "../feature-flags";

export const FeatureFlagsRouter = express.Router();

FeatureFlagsRouter.get("/auth", async (req, res) => {
  res
    .set("Cache-Control", "no-store")
    .json({
      reactAdmin: await isFeatureEnabled(REACT_ADMIN_FEATURE),
      authReady: req.app.locals.authReady,
    });
});

FeatureFlagsRouter.get("/", async (req, res) => {
  res.set("Cache-Control", "no-store").json(await getFeatureFlags());
});
