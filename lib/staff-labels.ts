const forms = {
  order: ["заказ", "заказа", "заказов"],
  product: ["товар", "товара", "товаров"],
  category: ["категория", "категории", "категорий"],
  modifier: ["группа модификаторов", "группы модификаторов", "групп модификаторов"],
};
const rules = new Intl.PluralRules("ru-RU");

export function countLabel(value: number, kind: keyof typeof forms) {
  const form = rules.select(value);
  return value + " " + forms[kind][form === "one" ? 0 : form === "few" ? 1 : 2];
}

export function importSummary(categories: number, products: number, modifiers?: number) {
  const labels = [countLabel(categories, "category"), countLabel(products, "product")];
  if (modifiers != null) labels.push(countLabel(modifiers, "modifier"));
  return labels.join(", ");
}

export function syncLabel(status: string) {
  const old = /^Imported (\d+) categories(?: and|,) (\d+) products(?:, (\d+) modifier groups)?$/.exec(status);
  if (old) return importSummary(Number(old[1]), Number(old[2]), old[3] ? Number(old[3]) : undefined);
  if (status === "Connection successful") return "Подключение успешно";
  if (status === "Connection failed") return "Ошибка подключения";
  if (status === "Sync failed") return "Ошибка синхронизации";
  return status;
}

export const statusLabels: Record<string, string> = {
  new: "Новый",
  accepted: "Принят",
  cooking: "Готовится",
  ready: "Готов",
  on_way: "В пути",
  delivered: "Доставлен",
  canceled: "Отклонен",
  cancelled: "Отклонен",
};
