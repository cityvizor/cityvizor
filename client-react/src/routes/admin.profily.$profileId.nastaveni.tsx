import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "@/features/profile-settings/settings";
export const Route = createFileRoute("/admin/profily/$profileId/nastaveni")({
  component: Settings,
});
