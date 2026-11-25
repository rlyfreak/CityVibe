/* ============================================================
   Изображения для места (несколько) и подборки (одно).
   Файл сжимается и перекодируется в браузере: это убирает EXIF
   и держит размер в пределах хранилища. Наружу ничего не уходит.
   ============================================================ */
import { useRef, useState } from "react";
import { useMediaLibrary, useUploadMedia } from "../api/admin";
import { ApiError } from "../api/client";
import type { RevisionMediaDto } from "../api/types";
import { Icon } from "./icons";
import { Spinner } from "./bits";
import { useToast } from "./Toasts";

const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
const MAX_INPUT = 5 * 1024 * 1024; // 5 МБ на исходный файл

/* Перекодируем через canvas: проверяется декодирование, удаляются метаданные */
async function prepare(file: File): Promise<{ mime: string; dataUrl: string }> {
  if (!ALLOWED.includes(file.type))
    throw new Error("Подходят только JPEG, PNG или WebP");
  if (file.size > MAX_INPUT) throw new Error("Файл больше 5 МБ");
  const bitmap = await createImageBitmap(file);
  let side = 1200;
  let quality = 0.78;
  let out = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Браузер не смог обработать изображение");
    ctx.drawImage(bitmap, 0, 0, w, h);
    out = canvas.toDataURL("image/jpeg", quality);
    if (out.length <= 700_000) break;
    side = Math.round(side * 0.8);
    quality = Math.max(0.45, quality - 0.12);
  }
  bitmap.close?.();
  if (out.length > 900_000)
    throw new Error("Изображение слишком большое даже после сжатия");
  return { mime: "image/jpeg", dataUrl: out };
}

export function MediaManager({
  value,
  onChange,
  max = 6,
  disabled,
  title = "Изображения",
  hint,
}: {
  value: RevisionMediaDto[];
  onChange: (next: RevisionMediaDto[]) => void;
  max?: number;
  disabled?: boolean;
  title?: string;
  hint?: string;
}) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const { data: library } = useMediaLibrary();
  const upload = useUploadMedia();
  const [busy, setBusy] = useState(false);
  const urlOf = (id: string) => library?.find((m) => m.id === id)?.url;

  const reindex = (items: RevisionMediaDto[]) =>
    items.map((m, i) => ({ ...m, sortOrder: i }));

  const addFiles = async (files: FileList | null) => {
    if (!files?.length || disabled) return;
    setBusy(true);
    const room = max - value.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (!picked.length) {
      toast.push("error", `Больше ${max} изображений добавить нельзя`);
      setBusy(false);
      return;
    }
    const added: RevisionMediaDto[] = [];
    for (const file of picked) {
      try {
        const prepared = await prepare(file);
        const res = await upload.mutateAsync({ ...prepared, altText: "" });
        added.push({
          mediaId: res.data.id,
          sortOrder: value.length + added.length,
          altText: "",
        });
      } catch (e) {
        toast.push(
          "error",
          "Не удалось добавить изображение",
          e instanceof ApiError
            ? e.userMessage
            : e instanceof Error
              ? e.message
              : undefined,
        );
      }
    }
    if (added.length) {
      onChange(reindex([...value, ...added]));
      toast.push(
        "success",
        added.length === 1
          ? "Изображение добавлено"
          : `Добавлено изображений: ${added.length}`,
      );
    }
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    onChange(reindex(next));
  };

  return (
    <section className="card adm-block">
      <h3>{title}</h3>
      {hint && <p className="small muted">{hint}</p>}

      <div className="adm-media">
        {value.map((item, i) => {
          const url = urlOf(item.mediaId);
          return (
            <div className="adm-media-item" key={item.mediaId}>
              <div className="adm-media-thumb">
                {url ? (
                  <img
                    src={url}
                    alt={item.altText || "Изображение"}
                    loading="lazy"
                  />
                ) : (
                  <Icon name="image" size={20} />
                )}
                {i === 0 && (
                  <span className="adm-media-first">
                    {max > 1 ? "Первое" : "Обложка"}
                  </span>
                )}
              </div>
              <div className="adm-media-body">
                <input
                  className="input"
                  maxLength={200}
                  disabled={disabled}
                  value={item.altText}
                  placeholder="Описание для незрячих и при сбое загрузки"
                  aria-label={`Описание изображения ${i + 1}`}
                  onChange={(e) =>
                    onChange(
                      value.map((m, k) =>
                        k === i ? { ...m, altText: e.target.value } : m,
                      ),
                    )
                  }
                />
                <div className="row">
                  {max > 1 && (
                    <>
                      <button
                        className="adm-icon-btn"
                        disabled={disabled || i === 0}
                        onClick={() => move(i, i - 1)}
                        aria-label="Раньше"
                      >
                        <Icon name="chevron-up" size={14} />
                      </button>
                      <button
                        className="adm-icon-btn"
                        disabled={disabled || i === value.length - 1}
                        onClick={() => move(i, i + 1)}
                        aria-label="Позже"
                      >
                        <Icon name="chevron-down" size={14} />
                      </button>
                    </>
                  )}
                  <span className="grow" />
                  <button
                    className="adm-icon-btn"
                    disabled={disabled}
                    onClick={() =>
                      onChange(reindex(value.filter((_, k) => k !== i)))
                    }
                    aria-label="Убрать изображение"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {!value.length && (
          <p className="small muted">
            Пока нет изображений — показывается нейтральная иллюстрация.
          </p>
        )}
      </div>

      {!disabled && value.length < max && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple={max > 1}
            className="sr-only"
            onChange={(e) => addFiles(e.target.files)}
            aria-label="Выбрать изображения"
          />
          <button
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? <Spinner size={16} /> : <Icon name="image" size={16} />}{" "}
            Добавить {max > 1 ? "изображения" : "изображение"}
          </button>
          <p className="small muted">
            JPEG, PNG или WebP до 5 МБ. Всего до {max}. Изображения сжимаются
            автоматически.
          </p>
        </>
      )}
    </section>
  );
}
