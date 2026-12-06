import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/layout/shell";
export const Route = createFileRoute("/admin")({ component: Shell });
