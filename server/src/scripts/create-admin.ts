import { isFeatureEnabled, REACT_ADMIN_FEATURE } from "../feature-flags";
import { UserRecord } from "../schema";

import { db, dbDestroy } from "../db";

import { hash as bcrypt_hash } from "bcryptjs";

(async () => {
  try {
    if (await isFeatureEnabled(REACT_ADMIN_FEATURE)) return;
    const [admin] = await db<UserRecord>("app.users")
      .insert({
        login: "admin",
        password: await bcrypt_hash("admin", 10),
        role: "admin",
      })
      .onConflict("login")
      .ignore()
      .returning("id");
    console.log(
      admin
        ? `Created default admin. Row id ${admin.id}`
        : "Default admin already exists."
    );
  } finally {
    await dbDestroy();
  }
})();
