import { NextResponse } from "next/server";

import { getDb, nowIso } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { CATEGORY_ORDER } from "@/lib/catalog-visibility";
import { slugify } from "@/lib/slug";

export const runtime = "nodejs";

const listCategories = `
  SELECT c.*, COUNT(CASE WHEN p.is_active = 1 THEN 1 END) AS product_count
  FROM categories c LEFT JOIN products p ON p.category_id = c.id
  GROUP BY c.id
  ORDER BY ${CATEGORY_ORDER}
`;

// Write only the order. Two full category PUTs can race, overwrite edits or swap equal ranks.
export async function PATCH(request: Request) {
  if (!(await getSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const { before, id, position } = body ?? {};
  if (!Array.isArray(before) || !Number.isSafeInteger(id) || !before.includes(id)
      || !Number.isSafeInteger(position) || position < 1 || position > before.length) {
    return NextResponse.json({ error: "Укажите позицию из списка" }, { status: 400 });
  }
  const db = getDb();
  const moved = db.transaction(() => {
    const rows = db.prepare(listCategories).all() as { id: number; admin_position: number | null }[];
    if (rows.length !== before.length || rows.some((row, i) => row.id !== before[i])) return false;
    const [item] = rows.splice(before.indexOf(id), 1);
    rows.splice(position - 1, 0, item);
    const update = db.prepare("UPDATE categories SET admin_position = ?, updated_at = ? WHERE id = ?");
    const now = nowIso();
    rows.forEach((row, i) => {
      if (row.admin_position !== i + 1) update.run(i + 1, now, row.id);
    });
    return true;
  }).immediate();
  if (!moved) {
    return NextResponse.json({ error: "Список изменился. Повторите действие." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const categories = getDb().prepare(listCategories).all();
  return NextResponse.json({ items: categories });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const nameRu = body?.nameRu?.toString()?.trim();
  const nameUz = body?.nameUz?.toString()?.trim();
  const slugInput = body?.slug?.toString()?.trim();
  const imageUrl = body?.imageUrl?.toString()?.trim() ?? null;
  const isActive = body?.isActive === undefined ? 1 : body.isActive ? 1 : 0;

  if (!nameRu || !nameUz) {
    return NextResponse.json({ error: "Укажите название категории на обоих языках" }, { status: 400 });
  }

  const db = getDb();
  let slug = slugInput ? slugify(slugInput) : slugify(nameRu);
  const exists = db
    .prepare("SELECT COUNT(1) as count FROM categories WHERE slug = ?")
    .get(slug) as { count: number };
  if (exists.count > 0) {
    slug = `${slug}-${Date.now()}`;
  }

  const now = nowIso();
  const lastOrder = db
    .prepare("SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM categories")
    .get() as { maxOrder: number };
  const sortOrder = (lastOrder?.maxOrder ?? 0) + 1;
  const result = db
    .prepare(
      `INSERT INTO categories (name_ru, name_uz, slug, image_url, sort_order, is_active, admin_hidden, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(nameRu, nameUz, slug, imageUrl, sortOrder, isActive, 1 - isActive, now, now);

  return NextResponse.json({ id: result.lastInsertRowid });
}
