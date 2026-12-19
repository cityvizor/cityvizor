import { db } from "./db";
import { FeatureFlagRecord } from "./schema";

export const PRECOMPUTED_ACCOUNTING_SUMMARIES_FEATURE =
  "precomputed-accounting-summaries";
export const EXCLUDE_INTERNAL_TRANSFERS_FEATURE = "exclude-internal-transfers";
export const REACT_ADMIN_FEATURE = "react-admin";

export async function getFeatureFlags(): Promise<Record<string, boolean>> {
  const flags = await db<FeatureFlagRecord>("app.feature_flags").select(
    "name",
    "enabled"
  );
  return Object.fromEntries(flags.map(flag => [flag.name, flag.enabled]));
}

export async function isFeatureEnabled(
  name: string,
  connection = db
): Promise<boolean> {
  const flag = await connection<FeatureFlagRecord>("app.feature_flags")
    .select("enabled")
    .where({ name })
    .first();
  return flag?.enabled === true;
}
