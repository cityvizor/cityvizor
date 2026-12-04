import { FilePicker } from "@/components/ui/file-picker";
import { calendarDate } from "@/shared/profile-links";
import { useDirty } from "@/shared/use-dirty";
import { useState, useRef, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { useProfile } from "@/features/profiles/profile-shell";
import { request, ApiError } from "@/api/http";
import { keys } from "@/api/query-keys";
import { decodeIdentity, identityScope } from "@/auth/session";
import { queryClient } from "@/app/providers";
import { Button, Field, Modal, ErrorMessage } from "@/components/ui/primitives";
import {
  uploadFields,
  prepareTasks,
  type UploadTask,
  type UploadResult,
} from "./upload-fields";
export function UploadWizard({
  year,
  onClose,
}: {
  year: number;
  onClose: () => void;
}) {
  const p = useProfile();
  const [format, setFormat] = useState("csv"),
    [step, setStep] = useState(0),
    [files, setFiles] = useState<Record<string, File>>({}),
    [modes, setModes] = useState<Record<string, string>>({}),
    [validity, setValidity] = useState(""),
    [tasks, setTasks] = useState<UploadTask[]>([]),
    [results, setResults] = useState<UploadResult[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  const [scope] = useState(() =>
    identityScope(decodeIdentity(localStorage.getItem("id_token"))),
  );
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const stepsRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const strip = stepsRef.current;
    if (!strip) return;
    const reveal = () => {
      const active = strip.querySelector<HTMLElement>('[aria-current="step"]');
      if (!active) return;
      const container = strip.getBoundingClientRect(),
        item = active.getBoundingClientRect();
      if (item.left < container.left)
        strip.scrollLeft += item.left - container.left;
      else if (item.right > container.right)
        strip.scrollLeft += item.right - container.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [step]);
  useEffect(() => {
    if (step !== 1) return;
    // A file dropped between fields must not open over the wizard.
    const preventFileNavigation = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, [step]);
  useDirty(busy || (step < 4 && Object.keys(files).length > 0));
  const kxx = format === "kxx",
    pbo = p.type === "pbo";
  const fields = uploadFields(pbo, kxx);
  function chooseFile(key: string, file?: File) {
    setFiles((previous) => {
      const next = { ...previous };
      if (file) next[key] = file;
      else delete next[key];
      return next;
    });
  }
  function close() {
    if (
      !busy &&
      (!Object.keys(files).length ||
        step === 4 ||
        confirm("Zahodit rozpracovaný import?"))
    )
      onClose();
  }
  async function send(selected: UploadTask[]) {
    const isCurrent = () =>
      mounted.current &&
      scope === identityScope(decodeIdentity(localStorage.getItem("id_token")));
    if (!isCurrent()) return;
    setBusy(true);
    setStep(4);
    setError(null);
    try {
      for (const task of selected) {
        if (!isCurrent()) return;
        const body = new FormData();
        body.set("year", String(year));
        body.set("validity", validity);
        task.files.forEach((f) => body.set(f.key, f.file));
        let result: UploadResult;
        try {
          const job = await request<{ id?: number }>(
            "/api/import/profiles/" + p.id + "/" + task.endpoint,
            { method: task.method, body },
          );
          result = {
            task,
            state: "accepted",
            job: job?.id ? String(job.id) : undefined,
          };
        } catch (e) {
          result = {
            task,
            state:
              e instanceof ApiError && e.status >= 400 && e.status < 500
                ? "failed"
                : "uncertain",
            message: e instanceof Error ? e.message : "Síťová chyba",
          };
        }
        if (!isCurrent()) return;
        setResults((previous) => [
          ...previous.filter((x) => x.task.key !== task.key),
          result,
        ]);
      }
    } finally {
      if (isCurrent()) {
        setBusy(false);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: keys.years(p.id) }),
          queryClient.invalidateQueries({ queryKey: keys.imports(p.id) }),
        ]);
      }
    }
  }
  return (
    <Modal title="Nahrát data" open onClose={close} busy={busy}>
      <p className="upload-context muted">
        {p.name} · {year}
      </p>
      <ol ref={stepsRef} className="steps" aria-label="Kroky importu">
        {[
          "Formát",
          "Soubory",
          "Režimy a platnost",
          "Souhrn",
          "Výsledek přenosu",
        ].map((name, i) => (
          <li
            key={name}
            aria-current={step === i ? "step" : undefined}
            className={step > i ? "complete" : ""}
          >
            <strong>{step > i ? "✓" : i + 1}</strong>
            {name}
          </li>
        ))}
      </ol>
      {step === 0 && (
        <>
          <fieldset className="format-options">
            <legend className="sr-only">Formát</legend>
            {[
              {
                value: "csv",
                name: "Cityvizor CSV",
                description: pbo
                  ? "Plány, platby a názvy analytických účtů příspěvkové organizace."
                  : "Účetnictví, rozpočet, faktury a akce jako samostatné CSV.",
              },
              ...(!pbo
                ? [
                    {
                      value: "kxx",
                      name: "GINIS KXX",
                      description:
                        "Dvojice účetního a rozpočtového KXX, případně vlastní CSV akcí.",
                    },
                  ]
                : []),
            ].map((option) => (
              <label className="format-option" key={option.value}>
                <input
                  type="radio"
                  name="import-format"
                  value={option.value}
                  checked={format === option.value}
                  onChange={() => {
                    setFormat(option.value);
                    setFiles({});
                    setModes({});
                    setTasks([]);
                  }}
                />
                <span>
                  {option.name}
                  <small>{option.description}</small>
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}
      {step === 1 && (
        <>
          {kxx &&
            ["accounting", "budget"].map((key, i) => (
              <FilePicker
                key={key}
                label={["Účetní KXX", "Rozpočtový KXX"][i]}
                accept=".kxx"
                allowDrop
                file={files[key]}
                onChange={(file) => chooseFile(key, file)}
              />
            ))}
          {fields.map((field) => (
            <FilePicker
              key={field.key}
              label={field.label}
              accept=".csv"
              allowDrop
              file={files[field.key]}
              onChange={(file) => chooseFile(field.key, file)}
            />
          ))}
        </>
      )}
      {step === 2 && (
        <>
          <Field label="Platnost dat">
            <input
              type="date"
              required
              value={validity}
              onChange={(e) => setValidity(e.target.value)}
            />
          </Field>
          {kxx && (
            <p className="muted">Dvojice KXX nahradí účetnictví i platby.</p>
          )}
          {fields
            .filter((field) => files[field.key])
            .map((field) => (
              <Field
                key={field.key}
                label={field.label + " · " + files[field.key].name}
              >
                <select
                  value={modes[field.key] || ""}
                  onChange={(e) =>
                    setModes((v) => ({ ...v, [field.key]: e.target.value }))
                  }
                >
                  <option value="">Vyberte režim</option>
                  <option value="POST">Nahradit</option>
                  {field.append && <option value="PATCH">Připojit</option>}
                </select>
              </Field>
            ))}
        </>
      )}
      {step === 3 && (
        <>
          <p>
            <strong>
              {p.name} · {year} · platnost {calendarDate(validity)}
            </strong>
          </p>
          {tasks.map((task) => (
            <section className="card" key={task.key}>
              <h3>
                {task.label} ·{" "}
                {task.method === "POST" ? "Nahradit" : "Připojit"}
              </h3>
              <p>
                {task.files
                  .map(
                    (f) =>
                      f.file.name +
                      " (" +
                      (f.file.size / 1024).toLocaleString("cs", {
                        maximumFractionDigits: 1,
                      }) +
                      " KiB)",
                  )
                  .join(" + ")}
              </p>
              <p>Rozsah: {task.scope}</p>
            </section>
          ))}
          <p className="muted">
            {tasks.some((task) => task.method === "POST") &&
              "Nahrazení smaže dosavadní data v uvedeném rozsahu. "}
            {tasks.some(
              (task) => task.key === "payments" && task.method === "POST",
            ) &&
              "Nahrazení faktur nemusí odstranit dříve vytvořené účetní řádky. "}
            {tasks.some((task) => task.method === "PATCH") &&
              "Připojení neodstraňuje duplicity. "}
            Limit je 10 MiB na požadavek.
          </p>
        </>
      )}
      {step === 4 && (
        <>
          <p role="status">
            {busy
              ? "Probíhá přenos…"
              : "Přenos skončil. Stav zpracování najdete v historii importů."}
          </p>
          {results.map((result) => (
            <section className="card" key={result.task.key}>
              <h3>{result.task.label}</h3>
              <p>
                {result.state === "accepted"
                  ? "Přijato ke zpracování"
                  : result.state === "failed"
                    ? "Odmítnuto"
                    : "Výsledek nejistý – před opakováním ověřte historii"}
                {result.job ? " · úloha #" + result.job : ""}
              </p>
              {result.message && <p>{result.message}</p>}
            </section>
          ))}
          <Link
            to="/admin/profily/$profileId/logy"
            params={{ profileId: String(p.id) }}
            onClick={(e) => {
              if (busy) e.preventDefault();
              else onClose();
            }}
          >
            Historie importů
          </Link>
          {!busy && results.some((x) => x.state === "failed") && (
            <Button
              onClick={() => {
                if (
                  confirm(
                    "Znovu odeslat pouze odmítnuté soubory? Přijaté ani nejisté úlohy se neopakují.",
                  )
                )
                  void send(
                    results
                      .filter((x) => x.state === "failed")
                      .map((x) => x.task),
                  );
              }}
            >
              Znovu odeslat odmítnuté
            </Button>
          )}
        </>
      )}
      <ErrorMessage error={error} />
      <footer>
        {step > 0 && step < 4 && (
          <Button
            onClick={() => {
              setStep(step - 1);
              setError(null);
            }}
          >
            Zpět
          </Button>
        )}
        <Button disabled={busy} onClick={close}>
          {step === 4 ? "Zavřít" : "Zrušit"}
        </Button>
        {step < 3 && (
          <Button
            variant="primary"
            onClick={() => {
              setError(null);
              try {
                if (step === 1 && !Object.keys(files).length)
                  throw new Error("Vyberte alespoň jeden soubor.");
                if (step === 1 && kxx && (!files.accounting || !files.budget))
                  throw new Error("Vyberte účetní i rozpočtový KXX.");
                if (step === 2)
                  setTasks(
                    prepareTasks(pbo, kxx, files, modes, year, validity),
                  );
                setStep(step + 1);
              } catch (e) {
                setError(e);
              }
            }}
          >
            Pokračovat
          </Button>
        )}
        {step === 3 && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void send(tasks)}
          >
            Odeslat ke zpracování
          </Button>
        )}
      </footer>
    </Modal>
  );
}
