"use client";

import { importSummary, syncLabel } from "@/lib/staff-labels";
import Image from "next/image";
import { useEffect, useState } from "react";

import { Card, GhostButton, PrimaryButton, SectionTitle } from "../_components/ui";
import ImageCropper from "../_components/image-cropper";

const connectionError = "Нет связи с сервером. Повторите попытку.";

async function fetchSettings(path: string) {
  const response = await fetch(path);
  const data = await response.json();
  if (!response.ok || !data?.item) throw new Error(connectionError);
  return data.item;
}

type Settings = {
  cafe_name: string;
  phone: string;
  address: string;
  work_hours: string;
  delivery_zone_enabled: number;
  delivery_center_lat: number;
  delivery_center_lng: number;
  delivery_radius_km: number;
  delivery_fee: number;
  min_order: number;
  currency: string;
  bonus_enabled: number;
  bonus_percent: number;
  bonus_redeem_amount: number;
  support_phone: string;
  instagram: string;
  telegram: string;
  splash_image_url: string;
  splash_title_ru: string;
  splash_title_uz: string;
  splash_subtitle_ru: string;
  splash_subtitle_uz: string;
  splash_show_once: number;
  catalog_mode: string;
  mobile_api_key: string;
  plum_base_url: string;
  plum_username: string;
  plum_password: string;
  eskiz_enabled: number;
  eskiz_email: string;
  eskiz_password: string;
  eskiz_from: string;
  eskiz_callback_url: string;
  cashier_username: string;
  cashier_password: string;
};

type PosterSettings = {
  account_name: string;
  access_token: string;
  username: string;
  password: string;
  use_token: number;
  import_categories: number;
  import_products: number;
  import_images: number;
  is_connected: number;
  last_sync_at: string | null;
  last_sync_status: string;
  last_sync_error: string;
  auto_sync_enabled: number;
  auto_sync_interval_minutes: number;
  webhook_secret: string;
  send_orders_to_poster: number;
  order_spot_id: string;
};

type IikoSettings = {
  base_url: string;
  app_id: string;
  client_secret: string;
  api_login: string;
  organization_id: string;
  terminal_group_id: string;
  order_type_id: string;
  payment_type_id: string;
  payment_type_kind: string;
  import_categories: number;
  import_products: number;
  import_images: number;
  auto_sync_enabled: number;
  auto_sync_interval_minutes: number;
  send_orders_to_iiko: number;
  is_connected: number;
  last_sync_at: string | null;
  last_sync_status: string;
  last_sync_error: string;
};

type SaveSection =
  | "all"
  | "application"
  | "splash"
  | "plum"
  | "eskiz"
  | "cashier"
  | "poster"
  | "iiko";

export default function SettingsPage() {
  const [form, setForm] = useState<Settings>({
    cafe_name: "",
    phone: "",
    address: "",
    work_hours: "",
    delivery_zone_enabled: 0,
    delivery_center_lat: 41.3111,
    delivery_center_lng: 69.2797,
    delivery_radius_km: 10,
    delivery_fee: 0,
    min_order: 0,
    currency: "сум",
    bonus_enabled: 1,
    bonus_percent: 0,
    bonus_redeem_amount: 0,
    support_phone: "",
    instagram: "",
    telegram: "",
    splash_image_url: "",
    splash_title_ru: "",
    splash_title_uz: "",
    splash_subtitle_ru: "",
    splash_subtitle_uz: "",
    splash_show_once: 1,
    catalog_mode: "real",
    mobile_api_key: "",
    plum_base_url: "https://pay.myuzcard.uz",
    plum_username: "",
    plum_password: "",
    eskiz_enabled: 0,
    eskiz_email: "",
    eskiz_password: "",
    eskiz_from: "4546",
    eskiz_callback_url: "",
    cashier_username: "",
    cashier_password: "",
  });
  const [poster, setPoster] = useState<PosterSettings>({
    account_name: "",
    access_token: "",
    username: "",
    password: "",
    use_token: 1,
    import_categories: 1,
    import_products: 1,
    import_images: 1,
    is_connected: 0,
    last_sync_at: null,
    last_sync_status: "",
    last_sync_error: "",
    auto_sync_enabled: 0,
    auto_sync_interval_minutes: 30,
    webhook_secret: "",
    send_orders_to_poster: 0,
    order_spot_id: "",
  });
  const [iiko, setIiko] = useState<IikoSettings>({
    base_url: "https://api-ru.iiko.services",
    app_id: "",
    client_secret: "",
    api_login: "",
    organization_id: "",
    terminal_group_id: "",
    order_type_id: "",
    payment_type_id: "",
    payment_type_kind: "Card",
    import_categories: 1,
    import_products: 1,
    import_images: 1,
    auto_sync_enabled: 0,
    auto_sync_interval_minutes: 30,
    send_orders_to_iiko: 0,
    is_connected: 0,
    last_sync_at: null,
    last_sync_status: "",
    last_sync_error: "",
  });
  const [loading, setLoading] = useState(true);
  const [savingSection, setSavingSection] = useState<SaveSection | null>(null);
  const [saveResult, setSaveResult] = useState<{
    section: SaveSection;
    ok: boolean;
    text: string;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testingPlum, setTestingPlum] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testingIiko, setTestingIiko] = useState(false);
  const [syncingIiko, setSyncingIiko] = useState(false);
  const [message, setMessage] = useState("");
  const [testingEskiz, setTestingEskiz] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropType, setCropType] = useState("image/jpeg");
  const [plumStatus, setPlumStatus] = useState<{
    ok: boolean | null;
    text: string;
  }>({ ok: null, text: "Не проверено" });

  const [loadFailed, setLoadFailed] = useState(false);

  const load = async () => {
    setLoading(true);
    setMessage("");
    setSaveResult(null);
    try {
      const [settings, posterSettings, iikoSettings] = await Promise.all(
        ["/api/settings", "/api/poster/settings", "/api/iiko/settings"].map(fetchSettings),
      );
      setForm({ ...settings, mobile_api_key: "", plum_password: "", eskiz_password: "", cashier_password: "" });
      setPoster({ ...posterSettings, access_token: "", password: "", webhook_secret: "" });
      setIiko({ ...iikoSettings, api_login: "", client_secret: "" });
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const save = async (section: SaveSection = "all") => {
    setSavingSection(section);
    setSaveResult(null);
    setMessage("");
    const requests: Array<Promise<Response>> = [];
    const savesGeneralSettings = [
      "all",
      "application",
      "splash",
      "plum",
      "eskiz",
      "cashier",
    ].includes(section);

    const saves = (name: SaveSection) => section === "all" || section === name;
    if (savesGeneralSettings) {
      requests.push(fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cafeName: form.cafe_name,
          phone: form.phone,
          address: form.address,
          workHours: form.work_hours,
          deliveryZoneEnabled: form.delivery_zone_enabled === 1,
          deliveryCenterLat: Number(form.delivery_center_lat),
          deliveryCenterLng: Number(form.delivery_center_lng),
          deliveryRadiusKm: Number(form.delivery_radius_km),
          deliveryFee: Number(form.delivery_fee),
          minOrder: Number(form.min_order),
          currency: form.currency,
          bonusEnabled: form.bonus_enabled === 1,
          bonusPercent: Number(form.bonus_percent),
          bonusRedeemAmount: Number(form.bonus_redeem_amount),
          supportPhone: form.support_phone,
          instagram: form.instagram,
          telegram: form.telegram,
          splashImageUrl: form.splash_image_url,
          splashTitleRu: form.splash_title_ru,
          splashTitleUz: form.splash_title_uz,
          splashSubtitleRu: form.splash_subtitle_ru,
          splashSubtitleUz: form.splash_subtitle_uz,
          splashShowOnce: form.splash_show_once === 1,
          catalogMode: "real",
          mobileApiKey: saves("application") ? form.mobile_api_key : undefined,
          plumBaseUrl: form.plum_base_url,
          plumUsername: form.plum_username,
          plumPassword: saves("plum") ? form.plum_password : undefined,
          eskizEnabled: form.eskiz_enabled === 1,
          eskizEmail: form.eskiz_email,
          eskizPassword: saves("eskiz") ? form.eskiz_password : undefined,
          eskizFrom: form.eskiz_from,
          eskizCallbackUrl: form.eskiz_callback_url,
          cashierUsername: saves("cashier") ? form.cashier_username : undefined,
          cashierPassword: saves("cashier") ? form.cashier_password : undefined,
        }),
      }));
    }

    if (saves("poster")) {
      requests.push(fetch("/api/poster/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountName: poster.account_name,
          accessToken: poster.access_token,
          username: poster.username,
          password: poster.password,
          useToken: poster.use_token === 1,
          importCategories: poster.import_categories === 1,
          importProducts: poster.import_products === 1,
          importImages: poster.import_images === 1,
          autoSyncEnabled: poster.auto_sync_enabled === 1,
          autoSyncIntervalMinutes: poster.auto_sync_interval_minutes,
          webhookSecret: poster.webhook_secret,
          sendOrdersToPoster: poster.send_orders_to_poster === 1,
          orderSpotId: poster.order_spot_id,
        }),
      }));
    }

    if (saves("iiko")) {
      requests.push(fetch("/api/iiko/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: iiko.base_url,
          appId: iiko.app_id,
          clientSecret: iiko.client_secret,
          apiKey: iiko.api_login,
          organizationId: iiko.organization_id,
          terminalGroupId: iiko.terminal_group_id,
          orderTypeId: iiko.order_type_id,
          paymentTypeId: iiko.payment_type_id,
          paymentTypeKind: iiko.payment_type_kind,
          importCategories: iiko.import_categories === 1,
          importProducts: iiko.import_products === 1,
          importImages: iiko.import_images === 1,
          autoSyncEnabled: iiko.auto_sync_enabled === 1,
          autoSyncIntervalMinutes: iiko.auto_sync_interval_minutes,
          sendOrdersToIiko: iiko.send_orders_to_iiko === 1,
        }),
      }));
    }

    try {
      const responses = await Promise.all(requests);
      const failedResponse = responses.find((response) => !response.ok);
      if (failedResponse) {
        const error = await failedResponse.json().catch(() => null);
        throw new Error(error?.error ?? "Не удалось сохранить настройки");
      }
      if (savesGeneralSettings) {
        setForm((prev) => ({
          ...prev,
          mobile_api_key: saves("application") ? "" : prev.mobile_api_key,
          plum_password: saves("plum") ? "" : prev.plum_password,
          eskiz_password: saves("eskiz") ? "" : prev.eskiz_password,
          cashier_password: saves("cashier") ? "" : prev.cashier_password,
        }));
      }
      if (saves("poster")) {
        setPoster((prev) => ({ ...prev, access_token: "", password: "", webhook_secret: "" }));
      }
      if (saves("iiko")) {
        setIiko((prev) => ({ ...prev, client_secret: "", api_login: "" }));
      }
      setSaveResult({ section, ok: true, text: "Сохранено" });
      setMessage("Сохранено");
    } catch (error) {
      const text = error instanceof TypeError ? connectionError
        : error instanceof Error ? error.message : "Не удалось сохранить настройки";
      setSaveResult({ section, ok: false, text });
      setMessage(text);
    } finally {
      setSavingSection(null);
    }
  };

  async function runIntegration(
    path: string,
    setBusy: (value: boolean) => void,
    label: string,
  ) {
    setBusy(true);
    setMessage("");
    setSaveResult(null);
    const plum = path === "plum/test";
    if (plum) setPlumStatus({ ok: null, text: "Проверка..." });
    try {
      const response = await fetch("/api/" + path, { method: "POST" });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        const text = response.status === 401
          ? "Войдите снова"
          : data?.error || "Не удалось выполнить запрос";
        if (plum) setPlumStatus({ ok: false, text });
        setMessage(text);
        return;
      }
      if (plum) {
        const text = `Подключено. Транзакций найдено: ${data.totalTransactions ?? 0}`;
        setPlumStatus({ ok: true, text });
        setMessage("Plum. " + text);
      } else {
        setMessage(path.endsWith("/sync")
          ? label + ": " + importSummary(data.importedCategories ?? 0, data.importedProducts ?? 0, data.importedModifierGroups)
          : "Подключение к " + label + " успешно");
      }
      // A connection test must not replace unsaved edits in the other sections.
      const provider = path.split("/")[0];
      if (provider === "poster" || provider === "iiko") {
        try {
          const { is_connected, last_sync_at, last_sync_status, last_sync_error } =
            await fetchSettings("/api/" + provider + "/settings");
          const status = { is_connected, last_sync_at, last_sync_status, last_sync_error };
          if (provider === "poster") setPoster(prev => ({ ...prev, ...status }));
          else setIiko(prev => ({ ...prev, ...status }));
        } catch {
          setMessage(prev => prev + ". Не удалось обновить статус");
        }
      }
    } catch {
      if (plum) setPlumStatus({ ok: false, text: connectionError });
      setMessage(connectionError);
    } finally {
      setBusy(false);
    }
  }

  const testConnection = () => runIntegration("poster/settings", setTesting, "Poster");
  const runSync = () => runIntegration("poster/sync", setSyncing, "Poster");
  const testIikoConnection = () => runIntegration("iiko/settings", setTestingIiko, "iiko");
  const runIikoSync = () => runIntegration("iiko/sync", setSyncingIiko, "iiko");
  const testPlumConnection = () => runIntegration("plum/test", setTestingPlum, "Plum");
  const testEskizConnection = () => runIntegration("eskiz/test", setTestingEskiz, "Eskiz");

  const uploadImage = async (file: File) => {
    const body = new FormData();
    body.append("file", file);
    const response = await fetch("/api/upload", { method: "POST", body });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.error ?? `Не удалось загрузить файл (${response.status})`);
    }
    const data = await response.json();
    return data.url as string;
  };

  if (loading) {
    return <div className="text-sm text-[var(--muted)]">Загрузка...</div>;
  }

  if (loadFailed) {
    return (
      <div role="alert" className="space-y-3">
        <p>Не удалось загрузить настройки.</p>
        <GhostButton onClick={load}>Повторить</GhostButton>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <SectionTitle
        title="Настройки"
        subtitle="Приложение, оплаты и системы учета."
      />

      <div className="flex flex-wrap gap-3">
        <PrimaryButton onClick={() => save("all")} disabled={savingSection !== null}>
          {savingSection === "all" ? "Сохранение..." : "Сохранить всё"}
        </PrimaryButton>
        <GhostButton onClick={load}>Обновить</GhostButton>
      </div>

      {message ? (
        <div role="status" className="rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-semibold text-[var(--ink)]">
          {message}
        </div>
      ) : null}

      <div className="flex flex-col gap-6">
        <Card className="space-y-4">
          <SectionTitle title="Приложение" subtitle="Публичные данные для мобильного клиента." />
          <Field label="Название">
            <input value={form.cafe_name} onChange={(e) => setForm({ ...form, cafe_name: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Телефон">
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Адрес">
            <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Часы работы">
            <input value={form.work_hours} onChange={(e) => setForm({ ...form, work_hours: e.target.value })} className={inputClass} />
          </Field>
          <p className="text-xs text-[var(--muted)]">
            Формат для проверки заказов: 09:00-23:00. Ночной график: 10:00-02:00.
          </p>
          <SwitchRow
            label="Проверять зону доставки"
            checked={form.delivery_zone_enabled === 1}
            onChange={(checked) => setForm({ ...form, delivery_zone_enabled: checked ? 1 : 0 })}
          />
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Центр: широта">
              <input type="number" step="any" value={form.delivery_center_lat} onChange={(e) => setForm({ ...form, delivery_center_lat: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Центр: долгота">
              <input type="number" step="any" value={form.delivery_center_lng} onChange={(e) => setForm({ ...form, delivery_center_lng: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Радиус доставки, км">
              <input type="number" min={0.1} step={0.1} value={form.delivery_radius_km} onChange={(e) => setForm({ ...form, delivery_radius_km: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Доставка">
              <input type="number" value={form.delivery_fee} onChange={(e) => setForm({ ...form, delivery_fee: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Мин. заказ">
              <input type="number" value={form.min_order} onChange={(e) => setForm({ ...form, min_order: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Валюта">
              <input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Бонус за доставленный заказ, %">
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={form.bonus_percent}
                onChange={(e) =>
                  setForm({
                    ...form,
                    bonus_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
                className={inputClass}
              />
            </Field>
          </div>
          <SwitchRow
            label="Начислять бонусы в приложении"
            checked={form.bonus_enabled === 1}
            onChange={(checked) => setForm({ ...form, bonus_enabled: checked ? 1 : 0 })}
          />
          <p className="text-xs text-[var(--muted)]">
            Начисление происходит только после завершения заказа кассиром. Бонусы Poster и iiko работают отдельно.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="API key для мобилки">
              <input type="password" autoComplete="new-password" placeholder="Пусто — без изменений" value={form.mobile_api_key} onChange={(e) => setForm({ ...form, mobile_api_key: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <SectionSaveControls section="application" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Splash экран" subtitle="Показывается один раз при первом запуске." />
          <Field label="Картинка">
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    setCropSrc(reader.result as string);
                    setCropType(file.type || "image/jpeg");
                    setCropOpen(true);
                  };
                  reader.readAsDataURL(file);
                  event.target.value = "";
                }}
                className={inputClass}
              />
              {form.splash_image_url ? (
                <Image
                  src={form.splash_image_url}
                  alt="Предпросмотр заставки"
                  width={1080}
                  height={1920}
                  unoptimized
                  className="h-44 w-full rounded-2xl object-contain bg-white"
                />
              ) : null}
            </div>
          </Field>
          <Field label="Заголовок RU">
            <textarea
              value={form.splash_title_ru}
              onChange={(e) => setForm({ ...form, splash_title_ru: e.target.value })}
              rows={3}
              className={textareaClass}
            />
          </Field>
          <Field label="Заголовок UZ">
            <textarea
              value={form.splash_title_uz}
              onChange={(e) => setForm({ ...form, splash_title_uz: e.target.value })}
              rows={3}
              className={textareaClass}
            />
          </Field>
          <Field label="Подзаголовок RU">
            <textarea
              value={form.splash_subtitle_ru}
              onChange={(e) => setForm({ ...form, splash_subtitle_ru: e.target.value })}
              rows={2}
              className={textareaClass}
            />
          </Field>
          <Field label="Подзаголовок UZ">
            <textarea
              value={form.splash_subtitle_uz}
              onChange={(e) => setForm({ ...form, splash_subtitle_uz: e.target.value })}
              rows={2}
              className={textareaClass}
            />
          </Field>
          <SwitchRow
            label="Показывать только при первом запуске"
            checked={form.splash_show_once === 1}
            onChange={(checked) => setForm({ ...form, splash_show_once: checked ? 1 : 0 })}
          />
          <SectionSaveControls section="splash" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Plum" subtitle="Оплата картой через PaymentWithoutRegistration и ConfirmPayment." />
          <Field label="Base URL">
            <input
              value={form.plum_base_url}
              onChange={(e) => setForm({ ...form, plum_base_url: e.target.value })}
              placeholder="https://pay.myuzcard.uz"
              className={inputClass}
            />
          </Field>
          <Field label="Логин Plum">
            <input
              value={form.plum_username}
              onChange={(e) => setForm({ ...form, plum_username: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Пароль Plum">
            <input
              type="password" autoComplete="new-password" placeholder="Пусто — без изменений"
              value={form.plum_password}
              onChange={(e) => setForm({ ...form, plum_password: e.target.value })}
              className={inputClass}
            />
          </Field>
          <p className="text-xs text-[var(--muted)]">
            Эти данные используются серверными API `/api/public/payments/plum/start` и `/api/public/payments/plum/confirm`.
          </p>
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p>
              <b>Статус:</b>{" "}
              {plumStatus.ok == null
                ? plumStatus.text
                : plumStatus.ok
                  ? "Подключено"
                  : "Ошибка"}
            </p>
            <p>
              <b>Результат:</b> {plumStatus.text}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <PrimaryButton onClick={testPlumConnection} disabled={testingPlum}>
              {testingPlum ? "Проверка Plum..." : "Проверить Plum"}
            </PrimaryButton>
          </div>
          <SectionSaveControls section="plum" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Eskiz SMS" subtitle="SMS-уведомления клиентам через Eskiz." />
          <SwitchRow
            label="Включить Eskiz"
            checked={form.eskiz_enabled === 1}
            onChange={(checked) => setForm({ ...form, eskiz_enabled: checked ? 1 : 0 })}
          />
          <Field label="Email Eskiz">
            <input
              value={form.eskiz_email}
              onChange={(e) => setForm({ ...form, eskiz_email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Пароль Eskiz">
            <input
              type="password" autoComplete="new-password" placeholder="Пусто — без изменений"
              value={form.eskiz_password}
              onChange={(e) => setForm({ ...form, eskiz_password: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Отправитель">
              <input
                value={form.eskiz_from}
                onChange={(e) => setForm({ ...form, eskiz_from: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Callback URL">
              <input
                value={form.eskiz_callback_url}
                onChange={(e) => setForm({ ...form, eskiz_callback_url: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Eskiz используется только для OTP-кода при регистрации нового аккаунта.
          </p>
          <div className="flex flex-wrap gap-3">
            <PrimaryButton onClick={testEskizConnection} disabled={testingEskiz}>
              {testingEskiz ? "Проверка Eskiz..." : "Проверить Eskiz"}
            </PrimaryButton>
          </div>
          <SectionSaveControls section="eskiz" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Касса" subtitle="Отдельный логин для кассира. Вход через /cashier/login." />
          <Field label="Логин кассы">
            <input
              value={form.cashier_username}
              onChange={(e) => setForm({ ...form, cashier_username: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Пароль кассы">
            <input
              type="password" autoComplete="new-password" placeholder="Пусто — без изменений"
              value={form.cashier_password}
              onChange={(e) => setForm({ ...form, cashier_password: e.target.value })}
              className={inputClass}
            />
          </Field>
          <p className="text-xs text-[var(--muted)]">
            Оставьте пароль пустым, чтобы сохранить текущий. При смене логина укажите новый пароль.
          </p>
          <SectionSaveControls section="cashier" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Poster" subtitle="Категории, товары и картинки подтягиваются из Poster." />
          <Field label="Аккаунт Poster">
            <input value={poster.account_name} onChange={(e) => setPoster({ ...poster, account_name: e.target.value })} placeholder="subdomain" className={inputClass} />
          </Field>
          <Field label="Token">
            <input type="password" autoComplete="new-password" placeholder="Пусто — без изменений" value={poster.access_token} onChange={(e) => setPoster({ ...poster, access_token: e.target.value })} className={inputClass} />
          </Field>
          <div className="grid gap-3 md:grid-cols-3">
            <SwitchRow
              label="Категории"
              checked={poster.import_categories === 1}
              onChange={(checked) => setPoster({ ...poster, import_categories: checked ? 1 : 0 })}
            />
            <SwitchRow
              label="Товары"
              checked={poster.import_products === 1}
              onChange={(checked) => setPoster({ ...poster, import_products: checked ? 1 : 0 })}
            />
            <SwitchRow
              label="Картинки"
              checked={poster.import_images === 1}
              onChange={(checked) => setPoster({ ...poster, import_images: checked ? 1 : 0 })}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <SwitchRow
              label="Автосинхронизация по таймеру"
              checked={poster.auto_sync_enabled === 1}
              onChange={(checked) => setPoster({ ...poster, auto_sync_enabled: checked ? 1 : 0 })}
            />
            <Field label="Интервал авто-sync, мин">
              <input
                type="number"
                min={1}
                value={poster.auto_sync_interval_minutes}
                onChange={(e) =>
                  setPoster({
                    ...poster,
                    auto_sync_interval_minutes: Number(e.target.value) || 30,
                  })
                }
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <SwitchRow
              label="Отправлять заказы в Poster"
              checked={poster.send_orders_to_poster === 1}
              onChange={(checked) => setPoster({ ...poster, send_orders_to_poster: checked ? 1 : 0 })}
            />
            <Field label="Poster spot_id для заказов">
              <input
                value={poster.order_spot_id}
                onChange={(e) => setPoster({ ...poster, order_spot_id: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p><b>Статус:</b> {poster.is_connected ? "Подключено" : "Не подключено"}</p>
            <p><b>Последняя синхронизация:</b> {poster.last_sync_at || "—"}</p>
            <p><b>Результат:</b> {poster.last_sync_error || syncLabel(poster.last_sync_status) || "—"}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <PrimaryButton onClick={testConnection} disabled={testing}>
              {testing ? "Проверка..." : "Проверить Poster"}
            </PrimaryButton>
            <PrimaryButton onClick={runSync} disabled={syncing}>
              {syncing ? "Синхронизация..." : "Синхронизировать"}
            </PrimaryButton>
          </div>
          <SectionSaveControls section="poster" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="iiko" subtitle="Меню и заказы через iikoCloud API." />
          <Field label="API URL">
            <input value={iiko.base_url} onChange={(e) => setIiko({ ...iiko, base_url: e.target.value })} className={inputClass} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="App ID">
              <input value={iiko.app_id} onChange={(e) => setIiko({ ...iiko, app_id: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Client Secret">
              <input type="password" autoComplete="new-password" placeholder="Пусто — без изменений" value={iiko.client_secret} onChange={(e) => setIiko({ ...iiko, client_secret: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <Field label="API Key">
            <input type="password" autoComplete="new-password" placeholder="Пусто — без изменений" value={iiko.api_login} onChange={(e) => setIiko({ ...iiko, api_login: e.target.value })} className={inputClass} />
          </Field>
          <p className="text-xs text-[var(--muted)]">
            App ID и Client Secret берутся из портала разработчика iiko, API Key — из iikoWeb. Авторизация использует `/api/v2/access_token`.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Organization ID">
              <input value={iiko.organization_id} onChange={(e) => setIiko({ ...iiko, organization_id: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Terminal Group ID">
              <input value={iiko.terminal_group_id} onChange={(e) => setIiko({ ...iiko, terminal_group_id: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Order Type ID">
              <input value={iiko.order_type_id} onChange={(e) => setIiko({ ...iiko, order_type_id: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Payment Type ID">
              <input value={iiko.payment_type_id} onChange={(e) => setIiko({ ...iiko, payment_type_id: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <SwitchRow label="Категории" checked={iiko.import_categories === 1} onChange={(checked) => setIiko({ ...iiko, import_categories: checked ? 1 : 0 })} />
            <SwitchRow label="Товары" checked={iiko.import_products === 1} onChange={(checked) => setIiko({ ...iiko, import_products: checked ? 1 : 0 })} />
            <SwitchRow label="Картинки" checked={iiko.import_images === 1} onChange={(checked) => setIiko({ ...iiko, import_images: checked ? 1 : 0 })} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <SwitchRow label="Автосинхронизация" checked={iiko.auto_sync_enabled === 1} onChange={(checked) => setIiko({ ...iiko, auto_sync_enabled: checked ? 1 : 0 })} />
            <Field label="Интервал, мин">
              <input type="number" min={1} value={iiko.auto_sync_interval_minutes} onChange={(e) => setIiko({ ...iiko, auto_sync_interval_minutes: Number(e.target.value) || 30 })} className={inputClass} />
            </Field>
          </div>
          <SwitchRow label="Отправлять заказы в iiko" checked={iiko.send_orders_to_iiko === 1} onChange={(checked) => setIiko({ ...iiko, send_orders_to_iiko: checked ? 1 : 0 })} />
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p><b>Статус:</b> {iiko.is_connected ? "Подключено" : "Не подключено"}</p>
            <p><b>Последняя синхронизация:</b> {iiko.last_sync_at || "—"}</p>
            <p><b>Результат:</b> {iiko.last_sync_error || syncLabel(iiko.last_sync_status) || "—"}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <PrimaryButton onClick={testIikoConnection} disabled={testingIiko}>
              {testingIiko ? "Проверка..." : "Проверить iiko"}
            </PrimaryButton>
            <PrimaryButton onClick={runIikoSync} disabled={syncingIiko}>
              {syncingIiko ? "Синхронизация..." : "Синхронизировать iiko"}
            </PrimaryButton>
          </div>
          <SectionSaveControls section="iiko" onSave={save} savingSection={savingSection} saveResult={saveResult} />
        </Card>
      </div>

      <ImageCropper
        open={cropOpen && Boolean(cropSrc)}
        imageSrc={cropSrc ?? ""}
        aspect={9 / 16}
        title="Обрезка splash"
        helperText="Обрежьте картинку так, как она будет видна на экране загрузки"
        targetWidth={1080}
        targetHeight={1920}
        maxWidth={1080}
        maxHeight={1920}
        outputType={cropType}
        onCancel={() => {
          setCropOpen(false);
          setCropSrc(null);
        }}
        onConfirm={async (file) => {
          const url = await uploadImage(file);
          setForm((prev) => ({ ...prev, splash_image_url: url }));
          setCropOpen(false);
          setCropSrc(null);
        }}
      />
    </div>
  );
}

function SectionSaveControls({
  section,
  onSave,
  savingSection,
  saveResult,
}: {
  section: SaveSection;
  onSave: (section: SaveSection) => Promise<void>;
  savingSection: SaveSection | null;
  saveResult: { section: SaveSection; ok: boolean; text: string } | null;
}) {
  const result = saveResult?.section === section ? saveResult : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--stroke)] pt-4">
      <span
        className={`text-sm font-semibold ${result?.ok === false ? "text-red-600" : "text-[var(--muted)]"}`}
      >
        {result?.text ?? ""}
      </span>
      <PrimaryButton onClick={() => onSave(section)} disabled={savingSection !== null}>
        {savingSection === section ? "Сохранение..." : "Сохранить"}
      </PrimaryButton>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-[var(--ink)]">{label}</span>
      {children}
    </label>
  );
}

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-semibold">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const inputClass =
  "w-full rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink)] shadow-sm focus:border-[var(--brand)] focus:outline-none";

const textareaClass =
  "w-full rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink)] shadow-sm focus:border-[var(--brand)] focus:outline-none";
