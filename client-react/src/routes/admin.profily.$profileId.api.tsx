import { createFileRoute } from "@tanstack/react-router";
import { Integration } from "@/features/imports/integration";
export const Route = createFileRoute("/admin/profily/$profileId/api")({
  component: Integration,
});
