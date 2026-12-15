/* eslint-disable @typescript-eslint/dot-notation */
import { DateTime } from "luxon";
import { ImportRecord } from "../../schema/database/import";
import { db } from "../../db";
import { Import } from "./import";
import { ProfileRecord, YearRecord } from "../../schema";
import { importCityvizor } from "./cityvizor/importer";
import { importInternetStream } from "./internetstream/importer";
import { importPbo } from "./pbo/importer";
import { importGinisKxx } from "./ginis/importer";
import { importLogger } from "./import-logger";
import { rebuildAccountingSummaries } from "./accounting-summaries";

const importTimeoutMinutes = 30;

export async function checkImportQueue() {
  const runningJob = await db<ImportRecord>("app.imports")
    .where({ status: "processing" })
    .first();

  if (runningJob) {
    const startedBeforeMinutes = runningJob.started
      ? -1 * DateTime.fromJSDate(runningJob.started).diffNow("minutes").minutes
      : 0;

    // let the previous job run
    if (startedBeforeMinutes < importTimeoutMinutes) return;
    // clear the old job with timeout
    else {
      console.log("[WORKER] Found a stale job in queue, removing.");

      const updateDataStale: Partial<ImportRecord> = {
        status: "error",
        error: "Job timed out without proper finish.",
        finished: DateTime.local().toJSDate(),
      };

      await db<ImportRecord>("app.imports")
        .where({ id: runningJob.id })
        .update(updateDataStale);
    }
  }

  const currentJob = await db<ImportRecord>("app.imports")
    .where({ status: "pending" })
    .orderBy("created", "asc")
    .first();

  if (!currentJob) return;

  const profile = await db<ProfileRecord>("app.profiles")
    .where({ id: currentJob.profileId })
    .first()
    .then(row => row);

  if (!profile) return;

  console.log(
    `[WORKER] ${DateTime.local().toJSDate()} Found a new ${currentJob.format
    } job, starting import for profile "${profile.name}" with type "${profile.type
    }"`
  );

  await db<ImportRecord>("app.imports")
    .where({ id: currentJob.id })
    .update({ status: "processing", started: DateTime.local().toJSDate() });

  importLogger.log("Starting the DB transaction.");

  const trx = await db.transaction();
  const options: Import.Options = {
    profileId: currentJob.profileId,
    year: currentJob.year,
    transaction: trx,
    importDir: currentJob.importDir,
    append: currentJob.append,
    format: currentJob.format,
    profileType: profile.type,
  };

  // Any exception catched in this try block will rollback the import transaction
  let error: Error | null = null;
  let warningCount = 0;
  try {
    let result: Import.Result = { accountingChanged: false };
    let defaultValidity: string | null | undefined;
    if (currentJob.format === "cityvizor") {
      result = await importCityvizor(options);
    } else if (currentJob.format === "internetstream") {
      const internetStreamResult = await importInternetStream(options);
      result = internetStreamResult;
      warningCount = internetStreamResult.warningCount;
    } else if (currentJob.format === "ginis_kxx") {
      const kxxResult = await importGinisKxx(options);
      result = kxxResult;
      warningCount = kxxResult.warningCount;
    } else if (
      currentJob.format === "pbo_expected_plan" ||
      currentJob.format === "pbo_real_plan" ||
      currentJob.format === "pbo_aa_names"
    ) {
      defaultValidity = await importPbo(options);
    } else {
      throw Error(`Unsupported import type: ${currentJob.format}`);
    }

    if (profile.type === "municipality" && result.accountingChanged) {
      importLogger.log("Rebuilding accounting summaries.");
      await rebuildAccountingSummaries(
        trx,
        currentJob.profileId,
        currentJob.year
      );
    }

    if (currentJob.format === "pbo_real_plan") {
      const year = trx<YearRecord>("app.years")
        .where({ profileId: currentJob.profileId, year: currentJob.year });
      if (currentJob.validity != null) {
        await year.update({ validity: currentJob.validity });
      } else if (defaultValidity) {
        await year.whereNull("validity").update({ validity: defaultValidity });
      }
    } else {
      await db<YearRecord>("app.years")
        .where({ profileId: currentJob.profileId, year: currentJob.year })
        .update({ validity: currentJob.validity });
    }
  } catch (err) {
    console.error(`[WORKER] ${DateTime.local().toJSDate()} Import error`, err);
    if (err instanceof Error) {
      importLogger.log(`Import failed: ${err.message}`);
      importLogger.log(`Additonal information: ${err["detail"]}`);
      error = err;
    } else {
      importLogger.log(`Import failed: ${err}`);
    }
  } finally {
    if (error) {
      // Rollback failed import transaction
      importLogger.log("Aborting the DB transaction, no changes made to the DB.");
      await trx.rollback();
    } else {
      importLogger.log("Import successful, committing the DB transaction.");
      await trx.commit();
    }
  }

  console.log("___LOGS____");
  console.log(importLogger.getLogs());
  console.log("_____________");

  const updateData: Partial<ImportRecord> = {
    status: error ? "error" : "success",
    error: error ? error.message : null,
    finished: DateTime.local().toJSDate(),
    logs: importLogger.getLogs(),
    warningCount,
  } as Partial<ImportRecord>;

  importLogger.clear();
  await db<ImportRecord>("app.imports")
    .where({ id: currentJob.id })
    .update(updateData);

  console.log(`[WORKER] ${DateTime.local().toJSDate()} Import finished.`);
}
