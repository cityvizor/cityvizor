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

export async function deleteSelfAccount(
  expectedAccountId: number,
  currentPassword: string,
) {
  try {
    await request(selfAccountPath, {
      ...json("DELETE", { currentPassword }),
      expectedAccountId,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 422)
      throw new Error("Současné heslo se nepodařilo ověřit.", { cause: error });
    throw error;
  }
}
