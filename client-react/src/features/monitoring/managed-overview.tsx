import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { years } from "@/api/profiles";
import type { Profile, Year } from "@/api/types";
import { Button, ErrorMessage } from "@/components/ui/primitives";

async function managedYears(ids: number[], signal: AbortSignal) {
  const rows: Record<number, Year[]> = {};
  const failed: number[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, ids.length) }, async () => {
      while (next < ids.length) {
        signal.throwIfAborted();
        const id = ids[next++];
        try {
          rows[id] = await years(id, signal);
        } catch {
          signal.throwIfAborted();
          failed.push(id);
        }
      }
    }),
  );
  return { rows, failed };
}

export function ManagedOverview({ assigned }: { assigned: Profile[] }) {
  const year = new Date().getFullYear();
  const mainProfiles = assigned.filter((p) => p.parent === null);
  const subprofiles = assigned.filter((p) => p.parent !== null);
  const budgetProfiles = assigned.filter(
    (p) => p.type === "municipality" || p.type === "pbo",
  );
  const ids = budgetProfiles.map((p) => p.id).sort((a, b) => a - b);
  const summaryQuery = useQuery({
    queryKey: ["managed-overview-years", ids],
    queryFn: ({ signal }) => managedYears(ids, signal),
    enabled: ids.length > 0,
  });
  const [expanded, setExpanded] = useState(false);
  const summaries = summaryQuery.data?.rows ?? {};
  const complete = ids.length === 0 || summaryQuery.data?.failed.length === 0;
  const missing = budgetProfiles.filter(
    (p) =>
      summaries[p.id] &&
      !summaries[p.id].some((y) => y.year === year && y.validity),
  );
  const failedYears = budgetProfiles.flatMap((p) =>
    (summaries[p.id] ?? [])
      .filter((y) => y.status === "error")
      .map((y) => ({ profile: p, year: y.year })),
  );
  const attention = [
    ...failedYears.map((item) => ({
      key: `error-${item.profile.id}-${item.year}`,
      missingData: false,
      profile: item.profile,
      title: `Poslední import roku ${item.year} skončil chybou`,
      tab: "logy" as const,
      action: "Zobrazit logy",
    })),
    ...missing.map((p) => ({
      key: `missing-${p.id}`,
      missingData: true,
      profile: p,
      title: `Chybí data za rok ${year}`,
      tab: "data" as const,
      action: "Spravovat roky",
    })),
  ].sort(
    (a, b) =>
      Number(a.profile.parent !== null) - Number(b.profile.parent !== null),
  );
  const visibleAttention = expanded ? attention : attention.slice(0, 8);
  const attentionGroups = [
    {
      label: "Hlavní profily",
      items: visibleAttention.filter((item) => item.profile.parent === null),
    },
    {
      label: "Podprofily",
      items: visibleAttention.filter((item) => item.profile.parent !== null),
    },
  ];
  return (
    <>
      <h1 className="sr-only">Přehled</h1>
      <ErrorMessage error={summaryQuery.error} />
      {!!summaryQuery.data?.failed.length && (
        <ErrorMessage error="Souhrny některých profilů se nepodařilo načíst. Načtěte stránku znovu." />
      )}
      <div className="overview-stats">
        {[
          {
            title: "Spravované profily",
            value: assigned.length,
            note: `Hlavní profily: ${mainProfiles.length} · podprofily: ${subprofiles.length}`,
          },
          {
            title: `Profily bez dat za rok ${year}`,
            value: complete ? missing.length : "—",
            note: "Obce a příspěvkové organizace",
          },
          {
            title: "Roky s chybou importu",
            value: complete ? failedYears.length : "—",
            note: "Podle posledního pokusu každého roku",
          },
          {
            title: "Připravované profily",
            value: assigned.filter((p) => p.status === "pending").length,
            note: "Zatím nejsou veřejné",
          },
        ].map((stat) => (
          <section className="card overview-stat" key={stat.title}>
            <h3>{stat.title}</h3>
            <strong className="overview-value">{stat.value}</strong>
            <small className="muted">{stat.note}</small>
          </section>
        ))}
      </div>
      <section className="card">
        <h2>Vyžaduje pozornost</h2>
        {summaryQuery.isFetching && !summaryQuery.data && (
          <p role="status">Načítám souhrny roků…</p>
        )}
        {complete && !attention.length && (
          <p className="muted">U přiřazených profilů není nic ke kontrole.</p>
        )}
        {attentionGroups
          .filter((group) => group.items.length > 0)
          .map((group) => (
            <section
              className="overview-attention-group"
              key={group.label}
              aria-label={group.label}
            >
              <h3>{group.label}</h3>
              {group.items.map((item) => (
                <div className="overview-attention-item" key={item.key}>
                  <div>
                    <strong>{item.profile.name}</strong>
                    <p>
                      {item.missingData ? (
                        <span className="badge status-error">{item.title}</span>
                      ) : (
                        item.title
                      )}
                    </p>
                  </div>
                  <Link
                    className="button secondary"
                    to={"/admin/profily/$profileId/" + item.tab}
                    params={{ profileId: String(item.profile.id) }}
                  >
                    {item.action}
                  </Link>
                </div>
              ))}
            </section>
          ))}
        {attention.length > 8 && (
          <Button onClick={() => setExpanded(!expanded)}>
            {expanded
              ? "Zobrazit méně"
              : `Zobrazit všechny podněty (${attention.length})`}
          </Button>
        )}
      </section>
    </>
  );
}
