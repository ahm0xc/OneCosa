import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ImagePlus, LoaderCircle } from "lucide-react";
import type { ProjectColor } from "../types";
import { processLogoFile, projectColorValue } from "../lib/state";

interface LogoUploaderProps {
  value: string | null;
  onChange: (logo: string | null) => void;
  onError: (message: string | null) => void;
  color: ProjectColor;
  error?: string | null;
}

export function LogoUploader({ value, onChange, onError, color, error }: LogoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const openPicker = () => {
    if (processing) return;
    inputRef.current?.click();
  };

  const acceptFile = async (file: File | undefined) => {
    if (!file || processing) return;
    onError(null);
    setProcessing(true);
    try {
      const logo = await processLogoFile(file);
      onChange(logo);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "We couldn't use that image. Try a PNG or JPG.");
    } finally {
      setProcessing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void acceptFile(event.currentTarget.files?.[0]);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || !event.currentTarget.contains(next)) setDragOver(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    setDragOver(false);
    void acceptFile(event.dataTransfer.files?.[0]);
  };

  const removeLogo = () => {
    onError(null);
    onChange(null);
  };

  return (
    <div className="logo-uploader">
      <input
        ref={inputRef}
        className="logo-file-input"
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleInputChange}
      />

      <div
        className={`logo-drop-wrap ${dragOver ? "is-dragover" : ""} ${value ? "has-image" : ""}`.trim()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <button
          type="button"
          className="logo-drop"
          onClick={openPicker}
          disabled={processing}
          aria-label={value ? "Change project logo" : "Upload a project logo"}
          title="Drop an image here, or click to browse"
        >
          {value ? (
            <img className="logo-drop-image" src={value} alt="Project logo preview" draggable={false} />
          ) : (
            <span
              className="logo-drop-empty"
              style={{ background: projectColorValue(color) }}
              aria-hidden="true"
            >
              <ImagePlus size={20} strokeWidth={1.5} />
            </span>
          )}
          {processing ? (
            <span className="logo-drop-busy" aria-hidden="true">
              <LoaderCircle size={18} strokeWidth={1.5} className="spin" />
            </span>
          ) : null}
        </button>
      </div>

      <div className="logo-uploader-copy">
        <span className="logo-uploader-title">{value ? "Logo added" : "Add a logo"}</span>
        <span className="logo-uploader-hint">
          Drop an image here, or click to browse. PNG, JPG, SVG or WebP, up to 8 MB
        </span>
        <div className="logo-uploader-actions">
          <button type="button" className="text-button" onClick={openPicker} disabled={processing}>
            {value ? "Replace image" : "Choose image"}
          </button>
          {value ? (
            <button type="button" className="text-button text-button-muted" onClick={removeLogo} disabled={processing}>
              Remove
            </button>
          ) : null}
        </div>
        {error ? (
          <span className="logo-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </div>
  );
}
