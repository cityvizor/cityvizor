import type { Profile } from "@/api/types";
export function publicLink(p: Profile) {
  if (p.type === "external") {
    try {
      const u = new URL(p.url);
      return ["http:", "https:"].includes(u.protocol) ? u.href : null;
    } catch {
      return null;
    }
  }
  return "/" + encodeURIComponent(p.url);
}
export const typeNames = {
  municipality: "Samospráva",
  pbo: "Příspěvková organizace",
  external: "Externí odkaz",
  empty: "Prázdný profil",
};
export const dateTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString("cs-CZ") : "—";

export function calendarDate(value?: string | null) {
  const parts = value?.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return parts
    ? `${Number(parts[3])}. ${Number(parts[2])}. ${parts[1]}`
    : value || "—";
}
