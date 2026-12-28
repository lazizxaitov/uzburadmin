"use client";

import { GhostButton } from "./ui";

export type ModifierOptionForm = {
  id?: number | null;
  iikoId?: string;
  nameRu: string;
  nameUz: string;
  price: number;
  maxQty: number;
  defaultQty: number;
  isActive: boolean;
  /** "always" | "o:<id опции>" | "p:<id размера>" */
  autoTriggers: string[];
};

export type ModifierGroupForm = {
  id?: number | null;
  iikoGroupId?: string;
  nameRu: string;
  nameUz: string;
  minQty: number;
  maxQty: number;
  freeQty: number;
  manualRules: boolean;
  isHidden: boolean;
  options: ModifierOptionForm[];
};

/** Группа модификаторов в формате API (snake_case из БД). */
export type ModifierGroupApi = {
  id: number;
  iiko_group_id: string;
  name_ru: string;
  name_uz: string;
  min_qty: number;
  max_qty: number;
  free_qty: number;
  manual_rules?: number;
  is_hidden?: number;
  options: Array<{
    id: number;
    iiko_id: string;
    name_ru: string;
    name_uz: string;
    price: number;
    max_qty: number;
    default_qty: number;
    is_active: number;
    auto_triggers?: string;
  }>;
};

function triggersFromApi(raw: string | undefined) {
  try {
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

export function modifierGroupsFromApi(
  groups: ModifierGroupApi[] | undefined,
): ModifierGroupForm[] {
  return (groups ?? []).map((group) => ({
    id: group.id,
    iikoGroupId: group.iiko_group_id,
    nameRu: group.name_ru,
    nameUz: group.name_uz,
    minQty: group.min_qty,
    maxQty: group.max_qty,
    freeQty: group.free_qty,
    manualRules: group.manual_rules === 1,
    isHidden: group.is_hidden === 1,
    options: group.options.map((option) => ({
      id: option.id,
      iikoId: option.iiko_id,
      nameRu: option.name_ru,
      nameUz: option.name_uz,
      price: option.price,
      maxQty: option.max_qty,
      defaultQty: option.default_qty,
      isActive: option.is_active === 1,
      autoTriggers: triggersFromApi(option.auto_triggers),
    })),
  }));
}

const inputClass =
  "w-full rounded-2xl border border-[var(--stroke)] bg-white px-3 py-2 text-sm";
const numberClass =
  "w-full rounded-2xl border border-[var(--stroke)] bg-white px-3 py-2 text-sm";

type RuleMode = "optional" | "one" | "many";

function ruleMode(group: ModifierGroupForm): RuleMode {
  if (group.minQty <= 0) return "optional";
  return group.minQty === 1 && group.maxQty === 1 ? "one" : "many";
}

function groupRule(group: ModifierGroupForm) {
  if (group.isHidden)
    return "Скрыта от покупателя — опции добавляются только автоматически";
  if (group.minQty > 0 && group.minQty === group.maxQty) {
    return group.minQty === 1
      ? "Обязательно, выбрать одно"
      : `Обязательно, ровно ${group.minQty}`;
  }
  if (group.minQty > 0)
    return `Обязательно, от ${group.minQty} до ${group.maxQty}`;
  return `Необязательно, до ${group.maxQty}`;
}

export default function ModifierGroupsEditor({
  value,
  onChange,
  syncedFromIiko,
  portions = [],
}: {
  value: ModifierGroupForm[];
  onChange: (next: ModifierGroupForm[]) => void;
  syncedFromIiko: boolean;
  /** Размеры товара — для условия «добавлять при выборе размера». */
  portions?: Array<{ id?: number; label: string }>;
}) {
  const updateGroup = (index: number, patch: Partial<ModifierGroupForm>) => {
    const next = [...value];
    next[index] = { ...next[index], ...patch };
    onChange(next);
  };

  const updateOption = (
    groupIndex: number,
    optionIndex: number,
    patch: Partial<ModifierOptionForm>,
  ) => {
    const options = [...value[groupIndex].options];
    options[optionIndex] = { ...options[optionIndex], ...patch };
    updateGroup(groupIndex, { options });
  };

  // Правила, изменённые вручную, синхронизация iiko больше не перезаписывает.
  const updateRules = (index: number, patch: Partial<ModifierGroupForm>) =>
    updateGroup(index, { ...patch, manualRules: true });

  const setMode = (index: number, mode: RuleMode) => {
    const group = value[index];
    if (mode === "optional")
      updateRules(index, { minQty: 0, maxQty: Math.max(1, group.maxQty) });
    if (mode === "one") updateRules(index, { minQty: 1, maxQty: 1 });
    if (mode === "many") {
      const min = Math.max(2, group.minQty);
      updateRules(index, { minQty: min, maxQty: Math.max(min, group.maxQty) });
    }
  };

  const toggleTrigger = (
    groupIndex: number,
    optionIndex: number,
    trigger: string,
  ) => {
    const current = value[groupIndex].options[optionIndex].autoTriggers;
    updateOption(groupIndex, optionIndex, {
      autoTriggers: current.includes(trigger)
        ? current.filter((item) => item !== trigger)
        : [...current, trigger],
    });
  };

  const triggerLabel = (trigger: string) => {
    if (trigger === "always") return "Всегда";
    const id = Number(trigger.slice(2));
    if (trigger.startsWith("p:")) {
      return `Размер: ${portions.find((item) => item.id === id)?.label ?? `#${id}`}`;
    }
    for (const group of value) {
      const option = group.options.find((item) => item.id === id);
      if (option) return option.nameRu;
    }
    return `Опция #${id}`;
  };

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-[var(--ink)]">
            Модификаторы
          </p>
          <p className="text-xs text-[var(--muted)]">
            Покупатель выбирает их перед добавлением в корзину (например, тесто,
            соус, добавки).
          </p>
        </div>
        <GhostButton
          onClick={() =>
            onChange([
              ...value,
              {
                nameRu: "",
                nameUz: "",
                minQty: 0,
                maxQty: 1,
                freeQty: 0,
                manualRules: true,
                isHidden: false,
                options: [],
              },
            ])
          }
        >
          Добавить группу
        </GhostButton>
      </div>

      {syncedFromIiko && value.some((group) => group.iikoGroupId) ? (
        <p className="rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Модификаторы загружены из iiko. При синхронизации состав, русские
          названия, цены и лимиты обновятся из iiko. Скрытые здесь опции и ваши
          узбекские названия сохранятся.
        </p>
      ) : null}

      {value.map((group, groupIndex) => (
        <div
          key={group.id ?? `new-${groupIndex}`}
          className="space-y-3 rounded-2xl border border-[var(--stroke)] p-3"
        >
          <div className="grid gap-2 md:grid-cols-[1fr_1fr_90px_90px_90px_auto]">
            <input
              placeholder="Название группы RU (например, Соус)"
              value={group.nameRu}
              onChange={(event) =>
                updateGroup(groupIndex, { nameRu: event.target.value })
              }
              className={inputClass}
            />
            <input
              placeholder="Название группы UZ"
              value={group.nameUz}
              onChange={(event) =>
                updateGroup(groupIndex, { nameUz: event.target.value })
              }
              className={inputClass}
            />
            <label className="text-[11px] text-[var(--muted)]">
              Мин.
              <input
                type="number"
                min={0}
                value={group.minQty}
                onChange={(event) =>
                  updateRules(groupIndex, {
                    minQty: Math.max(0, Number(event.target.value)),
                  })
                }
                className={numberClass}
              />
            </label>
            <label className="text-[11px] text-[var(--muted)]">
              Макс.
              <input
                type="number"
                min={1}
                value={group.maxQty}
                onChange={(event) =>
                  updateRules(groupIndex, {
                    maxQty: Math.max(1, Number(event.target.value)),
                  })
                }
                className={numberClass}
              />
            </label>
            <label className="text-[11px] text-[var(--muted)]">
              Бесплатно
              <input
                type="number"
                min={0}
                value={group.freeQty}
                onChange={(event) =>
                  updateRules(groupIndex, {
                    freeQty: Math.max(0, Number(event.target.value)),
                  })
                }
                className={numberClass}
              />
            </label>
            <GhostButton
              onClick={() =>
                onChange(value.filter((_, idx) => idx !== groupIndex))
              }
            >
              Удалить
            </GhostButton>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!group.isHidden
              ? (
                  [
                    ["optional", "Необязательно"],
                    ["one", "Обязательно: одно"],
                    ["many", "Обязательно: несколько"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setMode(groupIndex, mode)}
                    className={`rounded-full border px-3 py-1 text-xs font-bold ${
                      ruleMode(group) === mode
                        ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                        : "border-[var(--stroke)] bg-white"
                    }`}
                  >
                    {label}
                  </button>
                ))
              : null}
            <label className="flex items-center gap-1 text-xs font-semibold">
              <input
                type="checkbox"
                checked={group.isHidden}
                onChange={(event) =>
                  updateGroup(groupIndex, { isHidden: event.target.checked })
                }
              />
              Скрыть от покупателя (только автодобавление)
            </label>
          </div>
          <p className="text-xs text-[var(--muted)]">
            {groupRule(group)}
            {!group.isHidden && ruleMode(group) === "many"
              ? " — например, пицца 50/50: Мин. 2, Макс. 2."
              : ""}
            {group.manualRules && group.iikoGroupId
              ? " · правила заданы вручную, iiko их не перезапишет"
              : ""}
          </p>

          <div className="space-y-2">
            {group.options.map((option, optionIndex) => (
              <div
                key={option.id ?? `new-${optionIndex}`}
                className="space-y-1"
              >
                <div
                  className={`grid items-end gap-2 md:grid-cols-[1fr_1fr_110px_80px_auto_auto] ${
                    option.isActive ? "" : "opacity-50"
                  }`}
                >
                  <input
                    placeholder="Опция RU"
                    value={option.nameRu}
                    onChange={(event) =>
                      updateOption(groupIndex, optionIndex, {
                        nameRu: event.target.value,
                      })
                    }
                    className={inputClass}
                  />
                  <input
                    placeholder="Опция UZ"
                    value={option.nameUz}
                    onChange={(event) =>
                      updateOption(groupIndex, optionIndex, {
                        nameUz: event.target.value,
                      })
                    }
                    className={inputClass}
                  />
                  <label className="text-[11px] text-[var(--muted)]">
                    Доплата, сум
                    <input
                      type="number"
                      min={0}
                      value={option.price}
                      onChange={(event) =>
                        updateOption(groupIndex, optionIndex, {
                          price: Math.max(0, Number(event.target.value)),
                        })
                      }
                      className={numberClass}
                    />
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Макс. шт
                    <input
                      type="number"
                      min={1}
                      value={option.maxQty}
                      onChange={(event) =>
                        updateOption(groupIndex, optionIndex, {
                          maxQty: Math.max(1, Number(event.target.value)),
                        })
                      }
                      className={numberClass}
                    />
                  </label>
                  <label className="flex items-center gap-1 pb-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={option.isActive}
                      onChange={(event) =>
                        updateOption(groupIndex, optionIndex, {
                          isActive: event.target.checked,
                        })
                      }
                    />
                    Показывать
                  </label>
                  <GhostButton
                    onClick={() =>
                      updateGroup(groupIndex, {
                        options: group.options.filter(
                          (_, idx) => idx !== optionIndex,
                        ),
                      })
                    }
                  >
                    ✕
                  </GhostButton>
                </div>
                <AutoTriggers
                  option={option}
                  candidates={[
                    { key: "always", label: "Всегда" },
                    ...portions
                      .filter((portion) => portion.id)
                      .map((portion) => ({
                        key: `p:${portion.id}`,
                        label: `Размер: ${portion.label}`,
                      })),
                    ...value.flatMap((other, otherIndex) =>
                      otherIndex === groupIndex
                        ? []
                        : other.options
                            .filter((item) => item.id)
                            .map((item) => ({
                              key: `o:${item.id}`,
                              label: `${other.nameRu || "Группа"}: ${item.nameRu}`,
                            })),
                    ),
                  ]}
                  labelOf={triggerLabel}
                  onToggle={(trigger) =>
                    toggleTrigger(groupIndex, optionIndex, trigger)
                  }
                />
              </div>
            ))}
            <GhostButton
              onClick={() =>
                updateGroup(groupIndex, {
                  options: [
                    ...group.options,
                    {
                      nameRu: "",
                      nameUz: "",
                      price: 0,
                      maxQty: 1,
                      defaultQty: 0,
                      isActive: true,
                      autoTriggers: [],
                    },
                  ],
                })
              }
            >
              + Опция
            </GhostButton>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Условия автодобавления опции: всегда / при выборе размера / при выборе другой опции. */
function AutoTriggers({
  option,
  candidates,
  labelOf,
  onToggle,
}: {
  option: ModifierOptionForm;
  candidates: Array<{ key: string; label: string }>;
  labelOf: (trigger: string) => string;
  onToggle: (trigger: string) => void;
}) {
  const active = option.autoTriggers;
  return (
    <details
      className="rounded-2xl bg-[var(--accent)] px-3 py-1.5 text-xs"
    >
      <summary className="cursor-pointer font-semibold">
        Автодобавление:{" "}
        {active.length ? (
          <span className="text-[var(--ink)]">
            {active.map(labelOf).join(" · ")}
          </span>
        ) : (
          <span className="text-[var(--muted)]">нет</span>
        )}
      </summary>
      <p className="mt-1 text-[var(--muted)]">
        Опция выберется сама, если выполнено любое из условий. Например,
        «Большая коробка» — при выборе «Большая пицца». Новые опции и размеры
        появятся здесь после сохранения товара.
      </p>
      <div className="mt-1 flex flex-wrap gap-1.5 pb-1">
        {candidates.map((candidate) => (
          <button
            key={candidate.key}
            type="button"
            onClick={() => onToggle(candidate.key)}
            className={`rounded-full border px-2.5 py-1 font-semibold ${
              active.includes(candidate.key)
                ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                : "border-[var(--stroke)] bg-white"
            }`}
          >
            {candidate.label}
          </button>
        ))}
      </div>
    </details>
  );
}
