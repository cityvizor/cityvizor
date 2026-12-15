import express from "express";
import path from "path";
import multer from "multer";
import acl from "express-dynacl";
import schema from "express-jsonschema";
import extract from "extract-zip";
import fs from "fs-extra";
import config from "../../config";
import { db } from "../../db";
import { YearRecord, ProfileRecord } from "../../schema";
import { ImportRecord } from "../../schema/database/import";
import { move } from "fs-extra";
import { DateTime } from "luxon";
import { Import } from "../../worker/import/import";
import { isPositiveInteger } from "../../utils";
import { logger } from "../../logger";
import { Knex } from "knex";
const router = express.Router();

export const ImportAccountingRouter = router;

const importAccountingSchema = {
  body: {
    type: "object",
    properties: {
      year: { type: "string" },
      validity: { type: "string", format: "date" },
    },
    required: ["year"],
    additionalProperties: false,
  },
};

enum FileType {
  DATA_FILE = "data",
  PAYMENTS_FILE = "payments",
  EVENTS_FILE = "events",
  ACCOUNTING_FILE = "accounting",
  EXPECTED_PLAN_FILE = "expectedPlan",
  REAL_PLAN_FILE = "realPlan",
  AA_NAMES_FILE = "aaNames",
}

const importFormats: { [key in FileType]: Import.Format } = {
  data: "cityvizor",
  payments: "cityvizor",
  accounting: "cityvizor",
  events: "cityvizor",
  expectedPlan: "pbo_expected_plan",
  realPlan: "pbo_real_plan",
  aaNames: "pbo_aa_names",
};

const upload = multer({ dest: config.storage.tmp });
const odtUpload = multer({ dest: config.storage.tmp, limits: { fileSize: 10 * 1024 * 1024 } });
const odtCsvSizeLimit = 32 * 1024 * 1024;

// KXX files are a single annual snapshot, so this endpoint always replaces data.
router.post(
  "/profiles/:profile/ginis-kxx",
  acl("profile-accounting:write"),
  async (req, res, next) => {
    if (!isPositiveInteger(req.params.profile) || Number(req.params.profile) === 0) {
      return res.status(400).send("Invalid profile value.");
    }
    if (!await checkToken(Number(req.params.profile), req.user?.tokenCode)) {
      return res.status(403).send("Invalid token.");
    }
    return next();
  },
  upload.fields([
    { name: "accounting", maxCount: 1 },
    { name: "budget", maxCount: 1 },
  ]),
  async (req, res) => {
    const files = req.files as { [name: string]: Express.Multer.File[] } | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        schema.validate(importAccountingSchema)(req, res, error => {
          if (error) reject(error);
          else resolve();
        });
      });
      const accounting = files?.accounting?.[0];
      const budget = files?.budget?.[0];
      if (!accounting || !budget) {
        return res.status(400).send("Both accounting and budget KXX files are required.");
      }
      if ([accounting, budget].some(file => path.extname(file.originalname).toLowerCase() !== ".kxx" || file.size === 0)) {
        return res.status(400).send("Both inputs must be non-empty .kxx files.");
      }
      const year = Number(req.body.year);
      if (!isPositiveInteger(req.body.year) || year < 1900 || year > 9999) {
        return res.status(400).send("Invalid year value.");
      }

      let importDir: string | undefined;
      let job: ImportRecord;
      try {
        importDir = await Import.createImportDir();
        // Use multipart roles, rather than trusting arbitrary client filenames.
        await move(accounting.path, path.join(importDir, "ucto.kxx"));
        await move(budget.path, path.join(importDir, "rozp.kxx"));
        const directory = importDir;
        job = await db.transaction(async transaction => {
          const yearRecord = await ensureYearExists(Number(req.params.profile), year, transaction);
          return createImportJob("ginis_kxx", directory, yearRecord, false, req.body.validity, req.user?.id, transaction);
        });
      } catch (error) {
        if (importDir) await fs.remove(importDir);
        throw error;
      }
      return res.json(job);
    } finally {
      await Promise.all(Object.values(files ?? {}).flat().map(async file => {
        try {
          await fs.remove(file.path);
        } catch (error) {
          logger.warn(`Unable to clean up KXX upload: ${String(error)}`);
        }
      }));
    }
  }
);

// POST requests overwrite the current data.
// PATCH requests append the new data to the existing data.

router.post(
  "/profiles/:profile/payments",
  upload.fields([{ name: "payments" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.PAYMENTS_FILE, false);
  }
);

router.patch(
  "/profiles/:profile/payments",
  upload.fields([{ name: "payments" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.PAYMENTS_FILE, true);
  }
);

router.post(
  "/profiles/:profile/events",
  upload.fields([{ name: "events" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.EVENTS_FILE, false);
  }
);

router.patch(
  "/profiles/:profile/events",
  upload.fields([{ name: "events" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.EVENTS_FILE, true);
  }
);

router.post(
  "/profiles/:profile/data",
  upload.fields([{ name: "data" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.DATA_FILE, false);
  }
);

router.patch(
  "/profiles/:profile/data",
  upload.fields([{ name: "data" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.DATA_FILE, true);
  }
);

router.post(
  "/profiles/:profile/plans/expected",
  upload.fields([{ name: "expectedPlan" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.EXPECTED_PLAN_FILE, false);
  }
);

router.post(
  "/profiles/:profile/plans/real",
  upload.fields([{ name: "realPlan" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.REAL_PLAN_FILE, false);
  }
);

router.patch(
  "/profiles/:profile/plans/expected",
  upload.fields([{ name: "expectedPlan" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.EXPECTED_PLAN_FILE, true);
  }
);

router.patch(
  "/profiles/:profile/plans/real",
  upload.fields([{ name: "realPlan" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.REAL_PLAN_FILE, true);
  }
);
router.post(
  "/profiles/:profile/aa/names",
  upload.fields([{ name: "aaNames" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.AA_NAMES_FILE, false);
  }
);

router.patch(
  "/profiles/:profile/plans/real",
  upload.fields([{ name: "aaNames" }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    return processCsvImport(req, res, FileType.AA_NAMES_FILE, true);
  }
);

// Technical debt for historial reasons to not break backwards compatibility.
// TODO: Properly refactor this one day. Keeping this code to enable upload via ZIP.
// Ginis imports the data using the .zip functionality via ODT module
router.post(
  "/profiles/:profile/accounting",
  upload.fields([
    { name: "accounting", maxCount: 1 },
    { name: "zipFile", maxCount: 1 },
  ]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    logger.info(`Processing accounting import for profile '${req.params?.profile}' and year '${req.body?.year}'.`);

    const reqFiles = req.files as {
      [fieldname: string]: Express.Multer.File[];
    };

    // When both files missing throw error immediately
    if (!reqFiles || (!reqFiles.accounting && !reqFiles.zipFile)) {
      return res.status(400).send("Missing data file or zip file.");
    }
    if (!isPositiveInteger(req.body.year)) {
      return res.status(400).send("Invalid year value.");
    }

    const profileId = Number(req.params.profile);
    const year = Number(req.body.year);
    const isAuthorized = await checkToken(profileId, req.user?.tokenCode);

    if (!isAuthorized) {
      return res.status(403).send("Invalid token.");
    }

    const yearRecord = await ensureYearExists(profileId, year);
    const importDir = await Import.createImportDir();

    // If ZIP file has been upload it, extract it to the import directory
    // Otherwise move the CSV file to the import directory
    if (reqFiles.zipFile && reqFiles.zipFile[0]) {
      await extractZip(reqFiles.zipFile[0].path, importDir);
    } else {
      if (reqFiles.accounting && reqFiles.accounting[0])
        await move(
          reqFiles.accounting[0].path,
          path.join(importDir, "accounting.csv")
        );
    }

    const importDataFull = await createImportJob(
      "cityvizor",
      importDir,
      yearRecord,
      false,
      req.body.validity,
      req.user?.id
    );

    return res.json(importDataFull);
  }
);

router.post(
  "/profiles/:profile/subprofiles/plans/real",
  acl("profile-accounting:write"),
  async (req, res, next) => {
    const profileId = Number(req.params.profile);
    if (!isPositiveInteger(req.params.profile) || profileId < 1 || profileId > 2147483647) {
      return res.status(400).send("Invalid profile value.");
    }
    if (!await checkToken(profileId, req.user?.tokenCode)) {
      return res.status(403).send("Invalid token.");
    }
    return next();
  },
  odtUpload.single("zipFile"),
  async (req, res) => {
    const file = req.file;
    let importDir: string | undefined;
    let queued = false;
    try {
      await new Promise<void>((resolve, reject) => {
        schema.validate(importAccountingSchema)(req, res, error => {
          if (error) reject(error);
          else resolve();
        });
      });

      const year = Number(req.body.year);
      if (!isPositiveInteger(req.body.year) || year < 1900 || year > 9999) {
        return res.status(400).send("Invalid year value.");
      }
      const filename = file?.originalname.match(/^ODTPO\d+_00(\d{8})_(\d{4})(0[1-9]|1[0-2])_.+\.zip$/i);
      if (!file?.size || !filename) {
        return res.status(400).send("Expected a GINIS ODT ZIP with an organization identifier and YYYYMM period in its filename.");
      }
      const [, ico, exportYear, exportMonth] = filename;
      if (Number(exportYear) !== year) {
        return res.status(400).send("Import year does not match the ZIP filename.");
      }

      const directory = await Import.createImportDir();
      importDir = directory;
      let csvName: string | undefined;
      try {
        await extract(file.path, {
          dir: directory,
          onEntry(entry, zip) {
            const fileType = (entry.externalFileAttributes >>> 16) & 0o170000;
            const isRegular = (fileType === 0 || fileType === 0o100000) &&
              (entry.externalFileAttributes & 0x10) === 0;
            if (zip.entryCount !== 1 || !isRegular || !/^[^/\\]+\.csv$/i.test(entry.fileName) ||
              entry.uncompressedSize < 1 || entry.uncompressedSize > odtCsvSizeLimit) {
              throw new Error("Invalid ODT CSV entry.");
            }
            csvName = entry.fileName;
          },
        });
      } catch {
        return res.status(400).send("ZIP must contain one regular, non-empty CSV at its root (max 32 MiB).");
      }
      if (!csvName) {
        return res.status(400).send("ZIP must contain one non-empty CSV at its root.");
      }
      // Pass the validated period to the worker in the staged filename.
      const stagedName = `odt-${exportYear}-${exportMonth}.csv`;
      if (csvName !== stagedName) {
        await move(path.join(directory, csvName), path.join(directory, stagedName));
      }

      const result = await db.transaction(async transaction => {
        const subprofiles = await transaction<ProfileRecord>("app.profiles")
          .select("id")
          .where({ parent: Number(req.params.profile), ico, type: "pbo" })
          .limit(2)
          .forUpdate();
        if (!subprofiles.length) return 404;
        if (subprofiles.length > 1) return 409;

        const yearRecord = await ensureYearExists(subprofiles[0].id, year, transaction);
        await createImportJob("pbo_real_plan", directory, yearRecord, false, req.body.validity, req.user?.id, transaction);
        return 200;
      });
      queued = result === 200;
      if (result === 404) return res.status(result).send("No matching contribution organization under this profile.");
      if (result === 409) return res.status(result).send("Multiple contribution organizations match this identifier.");
      return res.sendStatus(result);
    } finally {
      const cleanup = [file?.path, queued ? undefined : importDir];
      for (const target of cleanup) {
        if (!target) continue;
        try {
          await fs.remove(target);
        } catch (error) {
          logger.warn(`Unable to clean up ODT upload: ${String(error)}`);
        }
      }
    }
  }
);

router.post(
  "/profiles/:profile/subprofile-accounting",
  upload.fields([{ name: "zipFile", maxCount: 1 }]),
  schema.validate(importAccountingSchema),
  acl("profile-accounting:write"),
  async (req, res) => {
    logger.info(`Processing subprofile accounting import for profile '${req.params?.profile}' and year '${req.body?.year}'.`);

    const reqFiles = req.files as {
      [fieldname: string]: Express.Multer.File[];
    };

    if (!reqFiles || !reqFiles.zipFile) {
      return res.status(400).send("Missing zip file.");
    }

    if (!isPositiveInteger(req.body.year)) {
      return res.status(400).send("Invalid year value.");
    }

    const profileId = Number(req.params.profile);
    const year = Number(req.body.year);
    const isAuthorized = await checkToken(profileId, req.user?.tokenCode);

    if (!isAuthorized) {
      return res.status(403).send("Invalid token.");
    }

    // Create shared directory and unzip main ZIP file
    const sharedDir = await Import.createImportDir();
    await extractZip(reqFiles.zipFile[0].path, sharedDir);
    const subprofileDir = path.join(sharedDir, fs.readdirSync(sharedDir)[0]);

    // Get all subprofile ZIP file paths and associated ICO values
    const subprofileImports: [path: string, ico: string][] = fs
      .readdirSync(subprofileDir)
      .filter(fileName => path.extname(fileName) === ".zip")
      .map(fileName => {
        // Identify profile from ICO
        const ico = fileName.split("_")[1].slice(2);
        if (!ico.match(/^\d{8}$/)) {
          throw new Error(`Invalid subprofile ZIP file name '${fileName}'`);
        }

        return [path.join(subprofileDir, fileName), ico];
      });

    logger.info(`Created directory '${sharedDir}' for subprofile import. ZIP files to be imported found: ${subprofileImports.length}.`);

    for (const [filePath, ico] of subprofileImports) {
      // Find profile with the provided ICO
      // Beware! If there are multiple profiles with the same ICO, the first is selected and the rest is ignored
      const subprofileId = await db<ProfileRecord>("app.profiles")
        .select("id")
        .where({ ico: ico })
        .first()
        .then(result => result?.id);

      if (!subprofileId) {
        logger.warn(`No profile exists for subprofile import with ICO '${ico}'.`);
        continue;
      }

      const yearRecord = await ensureYearExists(subprofileId, year);
      const importDir = await Import.createImportDir();

      // Unzip subprofile ZIP file to subprofile import directory
      await extractZip(filePath, importDir);

      await createImportJob(
        "cityvizor",
        importDir,
        yearRecord,
        false,
        req.body.validity,
        req.user?.id
      );
    }

    return res.sendStatus(200);
  }
);

async function processCsvImport(
  req,
  res,
  fileType: FileType,
  isAppend: boolean
) {
  logger.info(`Processing CSV import for profile '${req.params?.profile}' and year '${req.body?.year}'.`);

  // When file missing throw error immediately
  if (!req.files || !req.files[fileType.toString()]) {
    return res.status(400).send("Missing data file or zip file");
  }

  if (!isPositiveInteger(req.body.year)) {
    return res.status(400).send("Invalid year value.");
  }

  const profileId = Number(req.params.profile);
  const year = Number(req.body.year);
  const isAuthorized = await checkToken(profileId, req.user?.tokenCode);

  if (!isAuthorized) {
    return res.status(403).send("Invalid token.");
  }

  const yearRecord = await ensureYearExists(profileId, year);
  const importDir = await Import.createImportDir();

  // Move the CSV file to the import directory
  if (req.files[fileType.toString()] && req.files[fileType.toString()][0]) {
    await move(
      req.files[fileType.toString()][0].path,
      path.join(importDir, `${fileType.toString()}.csv`)
    );
  }

  const importDataFull = await createImportJob(
    importFormats[fileType],
    importDir,
    yearRecord,
    isAppend,
    req.body.validity,
    req.user?.id
  );

  res.json(importDataFull);
}

/*

  // check if tokenCode in profile is same as in token. if not, the token has been revoked (revoke all current tokens by changing the code)
  const profile = await db<ProfileRecord>("app.profiles")
    .select("id", "tokenCode")
    .where({ id: req.params.profile })
    .first();
  if (
    !profile ||
    (req.user.tokenCode && req.user.tokenCode !== profile.tokenCode)
  )
    return res.status(403).send("Token revoked.");

*/


async function checkToken(
  profileId: number,
  tokenCode?: number
): Promise<boolean> {
  if (tokenCode == undefined) {
    // If the request got past the ACL without a token,
    // then it is from an authorized use (admin or profile-admin).
    return true;
  }

  const profile = await db<ProfileRecord>("app.profiles")
    .select("id", "tokenCode")
    .where("id", profileId)
    .first();

  return profile != undefined && tokenCode === profile.tokenCode;
}

async function ensureYearExists(
  profileId: number,
  yearParam: number,
  connection: Knex = db
): Promise<YearRecord> {
  let year = await connection<YearRecord>("app.years")
    .where({ profileId: profileId, year: yearParam })
    .first();

  year ??= await connection<YearRecord>("app.years")
    .insert(
      {
        profileId: profileId,
        year: yearParam,
      },
      ["profileId", "year", "validity"]
    )
    .then(result => result[0]);

  if (!year) {
    throw new Error("Failed to create accounting year in database.");
  }

  return year;
}

async function createImportJob(
  format: Import.Format,
  importDir: string,
  year: YearRecord,
  isAppend: boolean,
  validity?: string,
  userId?: number,
  connection: Knex = db
): Promise<ImportRecord> {
  // Add import task to database queue (worker checks the table)
  const importData: Partial<ImportRecord> = {
    profileId: year.profileId,
    year: year.year,
    userId: userId,
    created: DateTime.local().toJSDate(),
    status: "pending",
    error: undefined,
    validity: validity,
    format: format,
    append: isAppend,
    importDir,
  };

  const importId = await connection<ImportRecord>("app.imports")
    .insert(importData, ["id"])
    .then(result => result[0]?.id);

  const importRecord = await connection<ImportRecord>("app.imports")
    .where({ id: importId })
    .first();

  if (!importRecord) {
    throw new Error("Failed to create import record in database.");
  }

  return importRecord;
}

async function extractZip(zipFile: string, unzipDir: string) {
  try {
    await extract(zipFile, { dir: unzipDir });
  } catch (err) {
    throw new Error("Unable to extract ZIP file: " + (err as Error)?.message);
  }

  const extractedFiles = await fs.readdir(unzipDir);

  return {
    dataFile: extractedFiles.filter(file => file.match(/data/i))[0],
    eventsFile: extractedFiles.filter(file => file.match(/events/i))[0],
    paymentsFile: extractedFiles.filter(file => file.match(/payments/i))[0],
  };
}
