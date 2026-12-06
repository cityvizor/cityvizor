import type { Profile } from "@/api/types";
export const profileStatusNames: Record<Profile["status"], string> = {
  visible: "Veřejný",
  hidden: "Skrytý",
  pending: "Připravovaný",
  preview: "Náhled",
};
export const importStatusNames: Record<string, string> = {
  pending: "Čeká ve frontě",
  processing: "Zpracovává se",
  success: "Zpracováno",
  error: "Chyba",
};
export function ImportStatus({ status }: { status?: string | null }) {
  return (
    <span className={"badge status-" + status}>
      {status ? importStatusNames[status] || status : "Žádná úloha"}
    </span>
  );
}
export function ProfileStatus({ status }: { status: Profile["status"] }) {
  return (
    <span className={"badge status-" + status}>
      {profileStatusNames[status] || status}
    </span>
  );
}
