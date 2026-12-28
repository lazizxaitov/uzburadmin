// Only locally edited presentation fields take precedence over POS imports.
// Price, stock, availability and variant mappings keep their provider rules.
type CopyField = "title_ru" | "title_uz" | "description_title_ru" | "description_title_uz"
  | "description_text_ru" | "description_text_uz";

export function importCopy(field: CopyField) {
  return `CASE WHEN EXISTS (
    SELECT 1 FROM product_overrides WHERE product_id = products.id AND field = '${field}'
  ) THEN products.${field} ELSE excluded.${field} END`;
}

export const imageOverrideSql =
  "SELECT 1 FROM product_overrides WHERE product_id = ? AND field = 'images'";
