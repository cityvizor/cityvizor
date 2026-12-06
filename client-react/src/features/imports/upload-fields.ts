export interface UploadField {
  key: string;
  label: string;
  endpoint: string;
  append: boolean;
  scope: string;
}
const payment = {
  key: "payments",
  label: "Faktury CSV",
  endpoint: "payments",
  append: true,
  scope: "platby; parser může vytvořit i účetní řádky",
};
const events = {
  key: "events",
  label: "Číselník akcí CSV",
  endpoint: "events",
  append: true,
  scope: "číselník akcí",
};
export function uploadFields(pbo: boolean, kxx: boolean): UploadField[] {
  return pbo
    ? [
        {
          key: "expectedPlan",
          label: "Očekávaný plán CSV",
          endpoint: "plans/expected",
          append: true,
          scope: "očekávané náklady a výnosy",
        },
        {
          key: "realPlan",
          label: "Reálný plán CSV",
          endpoint: "plans/real",
          append: true,
          scope: "skutečné náklady a výnosy",
        },
        payment,
        {
          key: "aaNames",
          label: "Analytické účty CSV",
          endpoint: "aa/names",
          append: false,
          scope: "názvy analytických účtů",
        },
      ]
    : kxx
      ? [events]
      : [
          {
            key: "data",
            label: "Společná data CSV",
            endpoint: "data",
            append: true,
            scope: "účetnictví a platby roku",
          },
          {
            key: "accounting",
            label: "Rozpočet CSV",
            endpoint: "accounting",
            append: false,
            scope: "účetnictví roku",
          },
          payment,
          events,
        ];
}
export interface UploadTask {
  key: string;
  label: string;
  endpoint: string;
  method: "POST" | "PATCH";
  files: { key: string; file: File }[];
  scope: string;
}
export interface UploadResult {
  task: UploadTask;
  state: "accepted" | "failed" | "uncertain";
  job?: string;
  message?: string;
}
export function prepareTasks(
  pbo: boolean,
  kxx: boolean,
  files: Record<string, File>,
  modes: Record<string, string>,
  year: number,
  validity: string,
): UploadTask[] {
  if (!Number.isInteger(year) || year < 1900 || year > 9999)
    throw new Error("Rok musí být celé číslo 1900–9999.");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(validity) ||
    new Date(validity + "T12:00:00Z").toISOString().slice(0, 10) !== validity
  )
    throw new Error("Vyplňte skutečné datum platnosti.");
  const tasks: UploadTask[] = [];
  if (kxx) {
    for (const key of ["accounting", "budget"])
      if (!files[key]?.size || !/\.kxx$/i.test(files[key].name))
        throw new Error("KXX vyžaduje oba neprázdné soubory .kxx.");
    tasks.push({
      key: "kxx",
      label: "Účetní + rozpočtový KXX",
      endpoint: "ginis-kxx",
      method: "POST",
      files: ["accounting", "budget"].map((key) => ({ key, file: files[key] })),
      scope: "účetnictví a platby roku",
    });
  }
  if (!pbo && !kxx && files.data && (files.accounting || files.payments))
    throw new Error(
      "Společná data nekombinujte s rozpočtem nebo fakturami kvůli riziku duplicit. Opravte výběr.",
    );
  for (const field of uploadFields(pbo, kxx)) {
    const file = files[field.key];
    if (!file) continue;
    if (!file.size || !/\.csv$/i.test(file.name))
      throw new Error(field.label + ": vyberte neprázdný CSV soubor.");
    const mode = modes[field.key];
    if (mode !== "POST" && !(mode === "PATCH" && field.append))
      throw new Error(field.label + ": vyberte podporovaný režim.");
    tasks.push({
      key: field.key,
      label: field.label,
      endpoint: field.endpoint,
      method: mode as "POST" | "PATCH",
      files: [{ key: field.key, file }],
      scope: field.scope,
    });
  }
  if (!tasks.length)
    throw new Error("Vyberte alespoň jeden podporovaný soubor.");
  return tasks;
}
