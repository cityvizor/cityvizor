import { ApiError, json, request } from "./http";
import type { User } from "./types";

const selfAccountPath = "/api/admin/account";

export const selfAccount = (expectedAccountId: number, signal?: AbortSignal) =>
  request<User>(selfAccountPath, { expectedAccountId, signal });

export const updateSelfAccount = (
  expectedAccountId: number,
  fields: Partial<Record<"name" | "email", string>>,
) =>
  request<User>(selfAccountPath, {
    ...json("PATCH", fields),
    expectedAccountId,
  });

export const updateSelfPassword = (
  id: number,
  currentPassword: string,
  password: string,
) =>
  submitWithPassword(selfAccountPath + "/password", id, "PATCH", {
    currentPassword,
    password,
  });

export const deleteSelfAccount = (id: number, currentPassword: string) =>
  submitWithPassword(selfAccountPath, id, "DELETE", { currentPassword });

async function submitWithPassword(
  path: string,
  expectedAccountId: number,
  method: "PATCH" | "DELETE",
  fields: { currentPassword: string; password?: string },
) {
  try {
    await request(path, { ...json(method, fields), expectedAccountId });
  } catch (error) {
    if (error instanceof ApiError && error.status === 422)
      throw new Error("Současné heslo se nepodařilo ověřit.", { cause: error });
    throw error;
  }
}
