import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { globalImport } from "@/api/monitoring";
import { Modal, Button, ErrorMessage } from "@/components/ui/primitives";
import { ImportStatus } from "@/components/ui/status";
import { calendarDate, dateTime } from "@/shared/profile-links";
export function ImportDetail({
  id,
  onClose,
}: {
  id: number;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ["global-import", id],
    queryFn: ({ signal }) => globalImport(id, signal),
  });
  const job = query.data;
  return (
    <Modal title={`Import #${id}`} open sheet onClose={onClose}>
      <ErrorMessage error={query.error} />
      {query.isPending && <p role="status">Načítám průběh…</p>}
      {job && (
        <>
          <p>
            <Link
              to="/admin/profily/$profileId/data"
              params={{ profileId: String(job.profileId) }}
            >
              {job.profileName}
            </Link>{" "}
            · rok {job.year}
          </p>
          <ImportStatus status={job.status} />
          <dl className="history-facts">
            <div>
              <dt>Vytvořeno</dt>
              <dd>{dateTime(job.created)}</dd>
            </div>
            <div>
              <dt>Spuštěno</dt>
              <dd>{dateTime(job.started)}</dd>
            </div>
            <div>
              <dt>Dokončeno</dt>
              <dd>{dateTime(job.finished)}</dd>
            </div>
            <div>
              <dt>Platnost dat</dt>
              <dd>{calendarDate(job.validity)}</dd>
            </div>
          </dl>
          {job.warningCount != null && <p>Varování: {job.warningCount}</p>}
          {job.error && <p role="alert">{job.error}</p>}
          <pre>{job.logs || "Log zatím není dostupný."}</pre>
        </>
      )}
      <Button disabled={query.isFetching} onClick={() => void query.refetch()}>
        Obnovit log
      </Button>
    </Modal>
  );
}
