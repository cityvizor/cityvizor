import { createFileRoute } from "@tanstack/react-router";
import { MonitoringGuard } from "@/features/monitoring/guard";
import { AdminImports } from "@/features/monitoring/imports";
import type { ImportFilter } from "@/api/monitoring";
const statuses = ["all", "error", "success", "running"] as const;
export const Route = createFileRoute("/admin/importy")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { status: ImportFilter; latest: boolean; q?: string } => ({
    status: statuses.find((v) => v === search.status) ?? "all",
    latest: search.latest === true || search.latest === "true",
    q:
      typeof search.q === "string" && search.q
        ? search.q.slice(0, 200)
        : undefined,
  }),
  component: () => (
    <MonitoringGuard>
      <AdminImports />
    </MonitoringGuard>
  ),
});
