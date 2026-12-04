import { useId, useState } from "react";
import { Button } from "./primitives";
export function FilePicker({
  label,
  accept,
  file,
  onChange,
  disabled = false,
  allowDrop = false,
}: {
  label: string;
  accept: string;
  file?: File;
  onChange: (file?: File) => void;
  disabled?: boolean;
  allowDrop?: boolean;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  function selectFiles(files: FileList | null) {
    if (!files?.length || disabled) return;
    const selected = files[0];
    if (allowDrop) {
      if (files.length > 1) {
        setError("Do jednoho pole vložte jen jeden soubor.");
        return;
      }
      if (
        !accept
          .split(",")
          .some((ext) => selected.name.toLowerCase().endsWith(ext))
      ) {
        setError("Vyberte soubor s příponou " + accept + ".");
        return;
      }
      if (!selected.size) {
        setError("Soubor je prázdný.");
        return;
      }
    }
    setError("");
    onChange(selected);
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div
        className="file-picker"
        data-dragging={dragging || undefined}
        onDragOver={
          allowDrop
            ? (e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = disabled ? "none" : "copy";
                setDragging(!disabled);
              }
            : undefined
        }
        onDragLeave={
          allowDrop
            ? (e) => {
                if (
                  e.relatedTarget instanceof Node &&
                  e.currentTarget.contains(e.relatedTarget)
                )
                  return;
                setDragging(false);
              }
            : undefined
        }
        onDrop={
          allowDrop
            ? (e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                setDragging(false);
                selectFiles(e.dataTransfer.files);
              }
            : undefined
        }
      >
        <input
          id={id}
          aria-label={label}
          type="file"
          className="sr-only"
          accept={accept}
          disabled={disabled}
          aria-describedby={id + "-hint" + (error ? " " + id + "-error" : "")}
          onChange={(e) => {
            selectFiles(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
        />
        <label htmlFor={id} className="button secondary">
          {file ? "Změnit soubor" : "Vybrat soubor"}
        </label>
        <small id={id + "-hint"} className="subline">
          {allowDrop
            ? `Nebo sem přetáhněte soubor ${accept}.`
            : `Povolené soubory: ${accept}`}
        </small>
        {error && (
          <small
            id={id + "-error"}
            className="subline field-error"
            role="alert"
          >
            {error}
          </small>
        )}
        {file && (
          <div className="file-info">
            <span>
              <span>{file.name}</span>
              <small className="subline">
                {(file.size / 1024).toLocaleString("cs", {
                  maximumFractionDigits: 1,
                })}{" "}
                KiB · pro změnu vyberte jiný soubor
              </small>
            </span>
            <Button
              disabled={disabled}
              aria-label={"Odebrat " + label}
              onClick={() => {
                setError("");
                onChange(undefined);
              }}
            >
              Odebrat
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
