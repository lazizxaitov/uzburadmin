"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import {
  Card,
  PrimaryButton,
  GhostButton,
  Modal,
} from "../_components/ui";
import ImageCropper from "../_components/image-cropper";

type Category = {
  id: number;
  name_ru: string;
  name_uz: string;
  slug: string;
  image_url?: string | null;
  position: number;
  is_active: number;
  admin_hidden: number;
  source_active: number;
};

export default function CategoriesPage() {
  const [items, setItems] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropType, setCropType] = useState<string>("image/jpeg");
  const [searchQuery, setSearchQuery] = useState("");
  const [form, setForm] = useState({
    nameRu: "",
    nameUz: "",
    slug: "",
    imageUrl: "",
  });

  const load = () => {
    setLoading(true);
    return fetch("/api/categories")
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((data) => setItems(data.items.map((item: Category, index: number) => ({
        ...item, position: index + 1,
      }))))
      .catch(() => setError("Не удалось загрузить категории"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setError(null);
    setForm({
      nameRu: "",
      nameUz: "",
      slug: "",
      imageUrl: "",
    });
  };

  const startEdit = (item: Category) => {
    setEditingId(item.id);
    setModalOpen(true);
    setForm({
      nameRu: item.name_ru,
      nameUz: item.name_uz,
      slug: item.slug,
      imageUrl: item.image_url ?? "",
    });
  };

  const uploadImage = async (file: File) => {
    const body = new FormData();
    body.append("file", file);
    const response = await fetch("/api/upload", { method: "POST", body });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      const message = error?.error ?? `Не удалось загрузить файл (${response.status})`;
      throw new Error(message);
    }
    const data = await response.json();
    return data.url as string;
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    const original = items.find(item => item.id === editingId);
    const payload = {
      nameRu: form.nameRu,
      nameUz: form.nameUz,
      slug: form.slug,
      imageUrl: original && form.imageUrl === (original.image_url ?? "")
        ? undefined : form.imageUrl || null,
    };

    try {
      const response = await fetch(editingId ? `/api/categories/${editingId}` : "/api/categories", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error ?? "Не удалось сохранить категорию");
        return;
      }
      resetForm();
      setModalOpen(false);
      load();
    } catch {
      setError("Не удалось сохранить категорию. Проверьте соединение и повторите попытку.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number, label: string) => {
    if (!window.confirm(`Удалить категорию «${label || "#" + id}»? Это действие нельзя отменить.`)) return;
    setError(null);
    try {
      const response = await fetch(`/api/categories/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      await load();
    } catch {
      setError("Не удалось удалить категорию. Обновите список и повторите попытку.");
    }
  };

  const toggleCategoryVisibility = async (item: Category) => {
    setError(null);
    const response = await fetch(`/api/categories/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !!item.admin_hidden }),
    }).catch(() => null);
    if (!response?.ok) setError("Не удалось изменить видимость категории");
    load();
  };

  const moveCategory = async (id: number, position: number) => {
    if (moving || position < 1 || position > items.length || !Number.isInteger(position)) return;
    setMoving(true);
    setError(null);
    try {
      const response = await fetch("/api/categories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, position, before: items.map(item => item.id) }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error ?? "Не удалось изменить порядок категорий");
      }
    } catch {
      setError("Не удалось изменить порядок категорий. Проверьте соединение.");
    } finally {
      await load();
      setMoving(false);
    }
  };

  const filteredItems = items.filter((item) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    return (
      item.name_ru.toLowerCase().includes(query) ||
      item.name_uz.toLowerCase().includes(query) ||
      item.slug.toLowerCase().includes(query)
    );
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[var(--ink)]">
            {"Категории"}
          </h2>
          <p className="mt-1 text-sm font-medium text-[var(--muted)]">
            {"Добавляйте и обновляйте категории каталога на двух языках."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={"Поиск по категориям"}
            className="h-10 w-64 rounded-2xl border border-[var(--stroke)] bg-white px-3 text-sm"
          />
          <GhostButton onClick={() => setSearchQuery("")}>
            {"Сброс"}
          </GhostButton>
        </div>
      </div>


      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--stroke)] bg-white/90 p-4">
        <div>
          <h3 className="text-lg font-bold text-[var(--ink)]">
            Список категорий
          </h3>
          <p className="text-sm text-[var(--muted)]">
            Добавляйте и редактируйте категории через модальное окно.
          </p>
        </div>
        <PrimaryButton
          onClick={() => {
            resetForm();
            setModalOpen(true);
          }}
        >
          Добавить
        </PrimaryButton>
      </div>

      {error ? (
        <Card className="border-[var(--danger)] bg-red-50/80 text-sm font-semibold text-red-700">
          {error}
        </Card>
      ) : null}

      <div className="overflow-hidden rounded-3xl border border-[var(--stroke)] bg-white/95">
        {loading ? (
          <div className="p-5">Загрузка...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-5">Пока нет категорий.</div>
        ) : (
          <div>
            <div className="hidden grid-cols-[88px_minmax(0,1fr)_220px] gap-4 border-b border-[var(--stroke)] bg-[var(--surface)] px-4 py-3 text-xs font-bold uppercase tracking-[0.08em] text-[var(--muted)] md:grid">
              <div>Фото</div>
              <div>Категория</div>
              <div className="text-right">Действия</div>
            </div>
            <div className="divide-y divide-[var(--stroke)]">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="grid gap-3 px-4 py-3 md:grid-cols-[88px_minmax(0,1fr)_220px] md:items-center"
              >
                <div className="overflow-hidden rounded-2xl border border-[var(--stroke)] bg-[var(--surface)]">
                  {item.image_url ? (
                    <Image
                      src={item.image_url}
                      alt={item.name_ru}
                      unoptimized
                      className="h-20 w-20 object-cover md:h-[72px] md:w-[88px]"
                      width={176}
                      height={144}
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center text-xs text-[var(--muted)] md:h-[72px] md:w-[88px]">
                      Нет фото
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-[var(--ink)]">
                    {item.name_ru}
                  </p>
                  <p className="truncate text-sm text-[var(--muted)]">
                    {item.name_uz}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
                    <span>ID: {item.id}</span>
                    <span>slug: {item.slug}</span>
                    <span>
                      {item.admin_hidden ? "Скрыта" : item.source_active ? "Активна" : "Недоступна в POS"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 md:justify-end">
                  <GhostButton
                    aria-label={`Поднять ${item.name_ru}`}
                    disabled={moving || item.position === 1}
                    onClick={() => moveCategory(item.id, item.position - 1)}
                  >
                    ↑
                  </GhostButton>
                  <GhostButton
                    aria-label={`Опустить ${item.name_ru}`}
                    disabled={moving || item.position === items.length}
                    onClick={() => moveCategory(item.id, item.position + 1)}
                  >
                    ↓
                  </GhostButton>
                  <input
                    key={item.position}
                    aria-label={`Позиция ${item.name_ru}`}
                    type="number"
                    disabled={moving}
                    min={1}
                    max={items.length}
                    defaultValue={item.position}
                    onKeyDown={event => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                    onBlur={event => {
                      const field = event.currentTarget;
                      const next = field.valueAsNumber;
                      if (!field.validity.valid || !Number.isInteger(next)) {
                        field.value = String(item.position);
                        setError(`Укажите позицию от 1 до ${items.length}`);
                      } else if (next !== item.position) {
                        field.value = String(item.position);
                        void moveCategory(item.id, next);
                      }
                    }}
                    className="h-9 w-20 rounded-2xl border border-[var(--stroke)] bg-white px-2 text-sm"
                  />
                  <GhostButton onClick={() => toggleCategoryVisibility(item)}>
                    {item.admin_hidden ? "Показать" : "Скрыть"}
                  </GhostButton>
                  <GhostButton onClick={() => startEdit(item)}>Ред.</GhostButton>
                  <GhostButton onClick={() => remove(item.id, item.name_ru)}>Удал.</GhostButton>
                </div>
              </div>
            ))}
            </div>
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          resetForm();
        }}
        title={editingId ? "Редактировать категорию" : "Новая категория"}
        footer={
          <div className="flex flex-wrap gap-3">
            <PrimaryButton onClick={submit} disabled={saving}>
              {saving ? "Сохранение..." : editingId ? "Сохранить" : "Создать"}
            </PrimaryButton>
            <GhostButton onClick={resetForm}>Очистить</GhostButton>
          </div>
        }
      >
        {error ? (
          <div className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {error}
          </div>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-semibold">
            Название (RU)
            <input
              value={form.nameRu}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, nameRu: event.target.value }))
              }
              className="mt-2 w-full rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink)]"
            />
          </label>
          <label className="text-sm font-semibold">
            Название (UZ)
            <input
              value={form.nameUz}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, nameUz: event.target.value }))
              }
              className="mt-2 w-full rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink)]"
            />
          </label>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="text-sm font-semibold">
            Slug
            <input
              value={form.slug}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, slug: event.target.value }))
              }
              className="mt-2 w-full rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink)]"
            />
          </label>
          <label className="text-sm font-semibold">
            Фото категории
            <input
              type="file"
              accept="image/*"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.currentTarget.value = "";
                if (file) {
                  const reader = new FileReader();
                  reader.onload = () => {
                    setCropSrc(reader.result as string);
                    setCropType(file.type || "image/jpeg");
                    setCropOpen(true);
                  };
                  reader.readAsDataURL(file);
                }
              }}
              className="mt-2 w-full rounded-2xl border border-dashed border-[var(--stroke)] bg-white px-4 py-3 text-sm text-[var(--muted)]"
            />
          </label>
        </div>

        {form.imageUrl ? (
          <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--stroke)]">
            <Image
              src={form.imageUrl}
              alt="preview"
              unoptimized
              className="h-40 w-full object-cover"
              width={1200}
              height={720}
            />
          </div>
        ) : null}
      </Modal>


      <ImageCropper
        open={cropOpen && Boolean(cropSrc)}
        imageSrc={cropSrc ?? ""}
        aspect={3 / 2}
        maxWidth={900}
        maxHeight={600}
        title="Обрезка категории"
        helperText="Обрежьте фото так, как оно будет видно в списке и каталоге"
        targetWidth={900}
        targetHeight={600}
        onCancel={() => {
          setCropOpen(false);
          setCropSrc(null);
        }}
        outputType={cropType}
        onConfirm={async (file) => {
          const url = await uploadImage(file);
          setForm((prev) => ({ ...prev, imageUrl: url }));
          setCropOpen(false);
          setCropSrc(null);
        }}
      />
    </div>
  );
}
