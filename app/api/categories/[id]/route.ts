import { NextRequest, NextResponse } from "next/server";

import { getDb, nowIso } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { slugify } from "@/lib/slug";

export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = Number((await params).id);
  if (!id) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const nameRu = body?.nameRu?.toString()?.trim();
  const nameUz = body?.nameUz?.toString()?.trim();
  const imageUrl = body?.imageUrl?.toString()?.trim() ?? null;
  const slugInput = body?.slug?.toString()?.trim();
  const sortOrder =
    body?.sortOrder !== undefined ? Number(body.sortOrder) : undefined;
  const hidden = typeof body?.isActive === "boolean" ? Number(!body.isActive) : null;

  if (!nameRu || !nameUz) {
    return NextResponse.json({ error: "Укажите название категории на обоих языках" }, { status: 400 });
  }

  const db = getDb();
  const slug = slugInput ? slugify(slugInput) : slugify(nameRu);
  const exists = db
    .prepare("SELECT id FROM categories WHERE slug = ? AND id != ?")
    .get(slug, id) as { id: number } | undefined;
  if (exists) {
    return NextResponse.json(
      { error: "Категория с таким slug уже существует" },
      { status: 409 }
    );
  }

  const now = nowIso();
  const result = db.prepare(
    `UPDATE categories
     SET name_ru = ?, name_uz = ?, slug = ?, image_url = ?, sort_order = COALESCE(?, sort_order),
         admin_hidden = COALESCE(?, admin_hidden),
         is_active = source_active AND NOT COALESCE(?, admin_hidden), updated_at = ?
     WHERE id = ?`
  ).run(
    nameRu,
    nameUz,
    slug,
    imageUrl,
    sortOrder ?? null,
    hidden,
    hidden,
    now,
    id
  );

  if (!result.changes) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = Number((await params).id);
  if (!id) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const db = getDb();
  db.prepare("DELETE FROM categories WHERE id = ?").run(id);
  return NextResponse.json({ ok: true });
}
