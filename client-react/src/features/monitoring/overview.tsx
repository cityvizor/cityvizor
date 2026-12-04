import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { overview } from "@/api/monitoring";
import { Route } from "@/routes/admin.prehled";
import { Button, Notice, ErrorMessage } from "@/components/ui/primitives";
import { ImportStatus } from "@/components/ui/status";
import { dateTime } from "@/shared/profile-links";
import { ImportDetail } from "./import-detail";
export function AdminOverview() {
  const query = useQuery({
    queryKey: ["admin-overview"],
    queryFn: ({ signal }) => overview(signal),
  });
  const { focus } = Route.useSearch();
  const [selected, setSelected] = useState<number>();
  const [expanded, setExpanded] = useState(false);
  const data = query.data;
  const items: {
    key: string;
    title: string;
    label: string;
    missingData?: boolean;
    detail: string;
    action: React.ReactNode;
  }[] = [];
  if (data) {
    if (focus === "all")
      for (const job of data.failed)
        items.push({
          key: `job-${job.id}`,
          title: job.profileName,
          label: "Import selhal",
          detail: `Rok ${job.year} · ${dateTime(job.created)}`,
          action: (
            <Button onClick={() => setSelected(job.id)}>Zobrazit průběh</Button>
          ),
        });
    if (focus === "all" || focus === "missing")
      for (const p of data.missing)
        items.push({
          key: `missing-${p.id}`,
          title: p.name,
          label: `Chybí data ${data.year}`,
          missingData: true,
          detail:
            "Rok nemá uloženou platnost dat. Zkontrolujte roky a případně nahrajte data.",
          action: (
            <Link
              className="button secondary"
              to="/admin/profily/$profileId/data"
              params={{ profileId: String(p.id) }}
            >
              Spravovat roky
            </Link>
          ),
        });
    if (focus === "preparing")
      for (const p of data.preparing)
        items.push({
          key: `preparing-${p.id}`,
          title: p.name,
          label: "Připravovaný profil",
          detail: "Profil zatím není veřejný.",
          action: (
            <Link
              className="button secondary"
              to="/admin/profily/$profileId/nastaveni"
              params={{ profileId: String(p.id) }}
            >
              Nastavení
            </Link>
          ),
        });
    if (focus === "all" || focus === "inactive")
      for (const u of data.inactive)
        items.push({
          key: `user-${u.id}`,
          title: u.name || u.login,
          label: !["admin", "profile-admin"].includes(u.role || "")
            ? "Účet bez administrační role"
            : "Dosud se nepřihlásil",
          detail: u.login,
          action: (
            <Link
              className="button secondary"
              to="/admin/spravci/$userId"
              params={{ userId: String(u.id) }}
            >
              Upravit účet
            </Link>
          ),
        });
  }
  return (
    <div className="monitoring-overview">
      <h1 className="sr-only">Přehled</h1>
      <ErrorMessage error={query.error} />
      {query.isPending && <p role="status">Načítám přehled…</p>}
      {data && (
        <>
          <div className="overview-stats monitoring-stats">
            <Link
              className="card overview-stat"
              to="/admin/importy"
              search={{ status: "error", latest: true }}
            >
              <h3>Chybné importy</h3>
              <strong className="overview-value">{data.failed.length}</strong>
              <span
                className={`badge ${data.failed.length ? "status-error" : "status-success"}`}
              >
                {data.failed.length
                  ? "Vyžadují kontrolu"
                  : "Bez chyb posledních pokusů"}
              </span>
              <small>Poslední pokus každého profilu a roku</small>
              <span className="overview-stat-action">Zobrazit importy →</span>
            </Link>
            <Link
              className="card overview-stat"
              to="/admin/prehled"
              search={{ focus: "missing" }}
            >
              <h3>Profily bez dat za rok {data.year}</h3>
              <strong className="overview-value">{data.missing.length}</strong>
              <span className="badge">Obce a příspěvkové organizace</span>
              <span className="overview-stat-action">Zobrazit profily →</span>
            </Link>
            <Link
              className="card overview-stat"
              to="/admin/prehled"
              search={{ focus: "preparing" }}
            >
              <h3>Připravované profily</h3>
              <strong className="overview-value">
                {data.preparing.length}
              </strong>
              <span className="badge status-pending">Zatím nejsou veřejné</span>
              <span className="overview-stat-action">Zobrazit profily →</span>
            </Link>
            <Link
              className="card overview-stat"
              to="/admin/prehled"
              search={{ focus: "inactive" }}
            >
              <h3>Neaktivní správci</h3>
              <strong className="overview-value">{data.inactive.length}</strong>
              <span className="badge">
                Bez administrační role nebo přihlášení
              </span>
              <span className="overview-stat-action">Zobrazit účty →</span>
            </Link>
          </div>
          <div className="overview-panels">
            <section className="card">
              <div className="overview-panel-header">
                <h2>
                  {focus === "missing"
                    ? `Profily bez dat za rok ${data.year}`
                    : focus === "preparing"
                      ? "Připravované profily"
                      : focus === "inactive"
                        ? "Neaktivní správci"
                        : "Vyžaduje pozornost"}{" "}
                  <span className="muted">({items.length})</span>
                </h2>
                {focus !== "all" && (
                  <Link to="/admin/prehled" search={{ focus: "all" }}>
                    Všechny podněty
                  </Link>
                )}
              </div>
              {!items.length && (
                <Notice>V této skupině není nic ke kontrole.</Notice>
              )}
              {(expanded ? items : items.slice(0, 8)).map((item) => (
                <div className="overview-attention-item" key={item.key}>
                  <div>
                    <span
                      className={
                        item.missingData ? "badge status-error" : "badge"
                      }
                    >
                      {item.label}
                    </span>
                    <strong>{item.title}</strong>
                    <p className="muted">{item.detail}</p>
                  </div>
                  {item.action}
                </div>
              ))}
              {items.length > 8 && (
                <Button onClick={() => setExpanded(!expanded)}>
                  {expanded
                    ? "Zobrazit méně"
                    : `Zobrazit všech ${items.length}`}
                </Button>
              )}
            </section>
            <section className="card">
              <div className="overview-panel-header">
                <h2>Poslední importy</h2>
                <Link
                  to="/admin/importy"
                  search={{ status: "all", latest: false }}
                >
                  Všechny importy →
                </Link>
              </div>
              {!data.recent.length ? (
                <Notice>Zatím žádné importy.</Notice>
              ) : (
                <ul className="overview-imports">
                  {data.recent.map((job) => (
                    <li key={job.id}>
                      <div>
                        <button
                          className="monitoring-text-button"
                          onClick={() => setSelected(job.id)}
                        >
                          {job.profileName}
                        </button>
                        <small>
                          Rok {job.year} · {dateTime(job.created)}
                        </small>
                        <small>Import #{job.id}</small>
                      </div>
                      <ImportStatus status={job.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
      {selected !== undefined && (
        <ImportDetail id={selected} onClose={() => setSelected(undefined)} />
      )}
    </div>
  );
}
