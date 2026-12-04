import { request } from "./http";
import type { ImportJob, User } from "./types";
export interface GlobalImport extends ImportJob {
  profileId: number;
  profileName: string;
  format?: string | null;
}
export interface Overview {
  year: number;
  missing: { id: number; name: string }[];
  preparing: { id: number; name: string }[];
  inactive: User[];
  failed: GlobalImport[];
  recent: GlobalImport[];
}
export type ImportFilter = "all" | "error" | "success" | "running";
export const overview = (signal?: AbortSignal) =>
  request<Overview>("/api/admin/overview", { signal });
export const globalImports = (
  status: ImportFilter,
  latest: boolean,
  page: number,
  size: number,
  profileName: string,
  signal?: AbortSignal,
) =>
  request<{ rows: GlobalImport[]; total: number; page: number }>(
    `/api/admin/imports?${new URLSearchParams({ status, latest: String(latest), page: String(page), size: String(size), q: profileName })}`,
    { signal },
  );
export const globalImport = (id: number, signal?: AbortSignal) =>
  request<GlobalImport>("/api/admin/imports/" + id, { signal });
