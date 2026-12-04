import { createFileRoute } from "@tanstack/react-router";
import { History } from "@/features/imports/history";
export const Route = createFileRoute("/admin/profily/$profileId/logy")({
  component: History,
});
