import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { years, imports, profiles, subprofilesSummary } from "@/api/profiles";
import { request } from "@/api/http";
import { keys } from "@/api/query-keys";
import type { Profile } from "@/api/types";
import { hasRole } from "@/auth/auth-store";
import { ErrorMessage } from "@/components/ui/primitives";
import { ImportStatus } from "@/components/ui/status";
import { calendarDate, dateTime } from "@/shared/profile-links";
import { UploadWizard } from "@/features/imports/upload-wizard";
import { useProfile } from "./profile-shell";

function SummaryCard({
  title,
  value,
  children,
  action,
}: {
  title: string;
  value: string | number;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <section className="card overview-stat overview-stat-clickable">
      <h3>{title}</h3>
      <strong className="overview-value">{value}</strong>
      <div className="overview-stat-detail">{children}</div>
      <div className="overview-stat-action">{action}</div>
    </section>
  );
}

export function ProfileOverview() {
  const p = useProfile();
  const currentYear = new Date().getFullYear();
  const admin = hasRole("admin");
  const yearQuery = useQuery({
    queryKey: keys.years(p.id),
    queryFn: ({ signal }) => years(p.id, signal),
  });
  const childrenSummaryQuery = useQuery({
    queryKey: keys.subprofilesSummary(p.id),
    queryFn: ({ signal }) => subprofilesSummary(p.id, signal),
  });
  const childSummary = childrenSummaryQuery.isError
    ? undefined
    : childrenSummaryQuery.data;
  const importQuery = useQuery({
    queryKey: keys.imports(p.id),
    queryFn: ({ signal }) => imports(p.id, signal),
  });
  const profileQuery = useQuery({
    queryKey: keys.profiles,
    queryFn: ({ signal }) => profiles(signal),
  });
  const publicQuery = useQuery({
    queryKey: ["public-profiles"],
    queryFn: ({ signal }) =>
      request<Profile[]>("/api/public/profiles", { signal }),
    enabled: !admin,
  });
  const [uploadYear, setUploadYear] = useState<number>();
  const current = yearQuery.data?.find((y) => y.year === currentYear);
  const failedYears = yearQuery.data
    ?.filter((y) => y.status === "error")
    .sort((a, b) => b.year - a.year);
  const childrenReady =
    profileQuery.data !== undefined &&
    (admin || publicQuery.data !== undefined);
  const children = Array.from(
    new Map(
      [
        ...(admin ? [] : (publicQuery.data ?? [])),
        ...(profileQuery.data ?? []),
      ].map((child) => [child.id, child]),
    ).values(),
  ).filter((child) => child.parent === p.id);
  const recent = importQuery.data
    ? [...importQuery.data]
        .sort(
          (a, b) =>
            new Date(b.created).getTime() - new Date(a.created).getTime() ||
            b.id - a.id,
        )
        .slice(0, 5)
    : undefined;
  const params = { profileId: String(p.id) };
  const yearHint = yearQuery.data
    ? null
    : yearQuery.isPending
      ? "Načítám roky…"
      : "Údaje o rocích nejsou dostupné.";
  const error =
    yearQuery.error ||
    importQuery.error ||
    profileQuery.error ||
    (!admin && publicQuery.error);
  const attention: {
    key: string;
    title: string;
    description: string;
    tab: "data" | "logy";
    label: string;
  }[] = [];
  if (yearQuery.data) {
    if (!yearQuery.data.length)
      attention.push({
        key: "empty",
        title: "Profil zatím nemá rozpočtový rok",
        description: "Nejprve přidejte rok, do kterého budete nahrávat data.",
        tab: "data",
        label: "Spravovat roky",
      });
    else if (!current)
      attention.push({
        key: "current",
        title: `Rozpočtový rok ${currentYear} není založený`,
        description:
          "Před nahráním letošních dat jej přidejte v rozpočtových rocích.",
        tab: "data",
        label: "Spravovat roky",
      });
    else if (current.hidden)
      attention.push({
        key: "hidden",
        title: `Rok ${currentYear} je skrytý`,
        description: "Před zveřejněním dat zkontrolujte viditelnost roku.",
        tab: "data",
        label: "Zkontrolovat rok",
      });
    for (const y of failedYears ?? [])
      attention.push({
        key: String(y.year),
        title: `Poslední import roku ${y.year} skončil chybou`,
        description: y.statusTime
          ? `Stav z ${dateTime(y.statusTime)}. Podrobnosti najdete v historii importů.`
          : "Podrobnosti a chybu najdete v historii importů.",
        tab: "logy",
        label: "Zobrazit logy",
      });
  }
  return (
    <>
      <h2 className="sr-only">Přehled profilu</h2>
      <ErrorMessage error={error} />
      <div className="overview-stats">
        <SummaryCard
          title={`Data pro rok ${currentYear}`}
          value={current?.year ?? "—"}
          action={
            current ? (
              <button
                type="button"
                className="overview-upload-action"
                onClick={() => setUploadYear(current.year)}
              >
                Nahrát data →
              </button>
            ) : (
              <Link to="/admin/profily/$profileId/data" params={params}>
                Spravovat roky →
              </Link>
            )
          }
        >
          {yearHint ||
            (current ? (
              <>
                <span>
                  Poslední import: <ImportStatus status={current.status} />
                </span>
                <small className="subline">
                  Platnost dat: {calendarDate(current.validity)}
                </small>
                {current.hidden && (
                  <small className="subline">Skrytý rok</small>
                )}
              </>
            ) : (
              "Letošní rozpočtový rok není založený."
            ))}
        </SummaryCard>
        <SummaryCard
          title="Rozpočtové roky"
          value={yearQuery.data?.length ?? "—"}
          action={
            <Link to="/admin/profily/$profileId/data" params={params}>
              Spravovat roky →
            </Link>
          }
        >
          {yearHint ||
            `Zveřejněné: ${yearQuery.data!.filter((y) => !y.hidden).length} · skryté: ${yearQuery.data!.filter((y) => y.hidden).length}`}
        </SummaryCard>
        <SummaryCard
          title="Chybné importy"
          value={failedYears?.length ?? "—"}
          action={
            <Link to="/admin/profily/$profileId/logy" params={params}>
              Zobrazit historii →
            </Link>
          }
        >
          {yearHint || (
            <>
              <span
                className={failedYears!.length ? "badge status-error" : "badge"}
              >
                {failedYears!.length
                  ? "Vyžaduje kontrolu"
                  : "Bez hlášené chyby"}
              </span>
              <small className="subline">
                Podle poslední úlohy každého roku.
              </small>
            </>
          )}
        </SummaryCard>
        <SummaryCard
          title="Přímé podprofily"
          value={childSummary?.total ?? (childrenReady ? children.length : "—")}
          action={
            <Link to="/admin/profily/$profileId/podprofily" params={params}>
              Zobrazit podprofily →
            </Link>
          }
        >
          {childSummary ? (
            <span
              className={
                "badge " +
                (childSummary.budgetCount === 0
                  ? ""
                  : childSummary.missingData
                    ? "status-error"
                    : "status-success")
              }
            >
              {childSummary.budgetCount === 0
                ? childSummary.total === 0
                  ? "Bez podprofilů"
                  : "Bez rozpočtových podprofilů"
                : childSummary.missingData
                  ? `Chybí data ${childSummary.year}: ${childSummary.missingData} z ${childSummary.budgetCount}`
                  : `Všechny mají data ${childSummary.year}`}
            </span>
          ) : (
            <span className="badge">
              {childrenSummaryQuery.isPending
                ? "Ověřuji data podprofilů…"
                : "Stav dat není dostupný"}
            </span>
          )}
          <small className="subline">
            {childrenReady
              ? "Dostupné podprofily přímo pod tímto profilem."
              : profileQuery.isPending || (!admin && publicQuery.isPending)
                ? "Načítám podprofily…"
                : "Seznam podprofilů není dostupný."}
          </small>
        </SummaryCard>
      </div>
      <div className="overview-panels">
        <section className="card overview-attention">
          <h2>Vyžaduje pozornost</h2>
          {!yearQuery.data ? (
            <p className="muted" role="status">
              {yearHint}
            </p>
          ) : attention.length ? (
            <div className="overview-attention-list">
              {attention.slice(0, 5).map((item) => (
                <div className="overview-attention-item" key={item.key}>
                  <div>
                    <strong>{item.title}</strong>
                    <p className="muted">{item.description}</p>
                  </div>
                  <Link
                    className="button secondary"
                    to={"/admin/profily/$profileId/" + item.tab}
                    params={params}
                  >
                    {item.label}
                  </Link>
                </div>
              ))}
              {attention.length > 5 && (
                <Link to="/admin/profily/$profileId/data" params={params}>
                  Další případy najdete v rozpočtových rocích →
                </Link>
              )}
            </div>
          ) : (
            <p className="overview-clear">
              Aktuální rok je založený a zveřejněný. U dostupných roků není
              hlášená chyba posledního importu.
            </p>
          )}
          <p className="overview-footnote">
            Stav importu nepotvrzuje správnost všech částek. Obsah dat ověříte
            na veřejném profilu.
          </p>
        </section>
        <section className="card overview-recent">
          <div className="overview-panel-header">
            <h2>Poslední importy</h2>
            <Link to="/admin/profily/$profileId/logy" params={params}>
              Celá historie →
            </Link>
          </div>
          {importQuery.isPending ? (
            <p role="status">Načítám importy…</p>
          ) : !recent ? (
            <p className="muted">Historie importů není dostupná.</p>
          ) : !recent.length ? (
            <p className="muted">Zatím žádná importní úloha.</p>
          ) : (
            <ol className="overview-imports">
              {recent.map((job) => (
                <li key={job.id}>
                  <div>
                    <strong>Import #{job.id}</strong>
                    <small className="subline">
                      Rok {job.year} · {dateTime(job.created)}
                    </small>
                    {job.warningCount != null && job.warningCount > 0 && (
                      <small className="subline">
                        Varování: {job.warningCount}
                      </small>
                    )}
                  </div>
                  <ImportStatus status={job.status} />
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      {!admin && childrenReady && children.length > 0 && (
        <p className="muted overview-footnote">
          Správa tohoto profilu sama neuděluje přístup k podprofilům. Upravovat
          můžete jen výslovně přiřazené profily.
        </p>
      )}
      {uploadYear !== undefined && (
        <UploadWizard
          year={uploadYear}
          onClose={() => setUploadYear(undefined)}
        />
      )}
    </>
  );
}
