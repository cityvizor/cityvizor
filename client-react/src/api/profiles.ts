import { request, json } from "./http";
import type {
  Profile,
  Year,
  User,
  ImportJob,
  Option,
  ProfileManager,
  SubprofilesSummary,
} from "./types";
export const profiles = (signal?: AbortSignal) =>
  request<Profile[]>("/api/admin/profiles", { signal });
export const profile = (id: number, signal?: AbortSignal) =>
  request<Profile>("/api/admin/profiles/" + id, { signal });
// PostgreSQL bigint je v současném REST vracený jako text.
type YearResponse = Omit<Year, "importPeriodMinutes"> & {
  importPeriodMinutes?: number | string | null;
};
export const years = async (
  id: number,
  signal?: AbortSignal,
): Promise<Year[]> => {
  const rows = await request<YearResponse[]>(
    "/api/admin/profiles/" + id + "/years",
    { signal },
  );
  return rows.map((row) => ({
    ...row,
    importPeriodMinutes:
      row.importPeriodMinutes == null ? null : Number(row.importPeriodMinutes),
  }));
};
export const users = async (signal?: AbortSignal): Promise<User[]> => {
  const rows = await request<User[]>("/api/admin/users", { signal });
  const missing = rows.filter(
    (row) =>
      row.role === "profile-admin" && !Array.isArray(row.managedProfiles),
  );
  let next = 0;
  // Původní seznam přiřazení nevrací, původní detail účtu ano.
  // Omezit souběh při načítání více správců na starším API.
  await Promise.all(
    Array.from({ length: Math.min(4, missing.length) }, async () => {
      while (next < missing.length) {
        signal?.throwIfAborted();
        const row = missing[next++];
        try {
          const detail = await user(row.id, signal);
          if (!Array.isArray(detail.managedProfiles))
            throw new Error("Detail účtu nevrátil přiřazené profily.");
          row.managedProfiles = detail.managedProfiles;
        } catch (error) {
          signal?.throwIfAborted();
          row.managedProfilesError =
            error instanceof Error ? error.message : String(error);
        }
      }
    }),
  );
  return rows;
};
export const user = (id: number, signal?: AbortSignal) =>
  request<User>("/api/admin/users/" + id, { signal });
export const assignments = (id: number, signal?: AbortSignal) =>
  request<number[]>("/api/admin/users/" + id + "/profiles", { signal });
export const imports = (id: number, signal?: AbortSignal) =>
  request<ImportJob[]>("/api/admin/profiles/" + id + "/imports", { signal });
export const options = async (
  name: string,
  signal?: AbortSignal,
): Promise<Option[]> => {
  if (name === "pbo-categories") {
    const rows = await request<
      { pboCategoryId: string; pboCategoryCsName: string }[]
    >("/api/admin/" + name, { signal });
    return rows.map((x) => ({
      id: x.pboCategoryId,
      name: x.pboCategoryCsName,
    }));
  }
  const rows = await request<{ sectionId: number; csName: string }[]>(
    "/api/admin/" + name,
    { signal },
  );
  return rows.map((x) => ({ id: x.sectionId, name: x.csName }));
};
export const patchProfile = (id: number, data: Partial<Profile>) =>
  request("/api/admin/profiles/" + id, json("PATCH", data));

export const profileManagers = (id: number, signal?: AbortSignal) =>
  request<ProfileManager[]>("/api/admin/profiles/" + id + "/managers", {
    signal,
  });

export const subprofilesSummary = (id: number, signal?: AbortSignal) =>
  request<SubprofilesSummary>(`/api/admin/profiles/${id}/subprofiles-summary`, {
    signal,
  });
