import {
  useState,
  type ReactNode,
  type ComponentProps,
  type FormEvent,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { clsx } from "clsx";
import i18n from "i18next";
import zh from "./zh-CN.json";
import en from "./en-US.json";
import { X, Copy, Check } from "lucide-react";
import type { Body, Field, Command, Result, State } from "./model";
export const area = location.pathname.startsWith("/admin") ? "admin" : "user";
const langKey = "xp-lang-" + area;
const requested = new URLSearchParams(location.search).get("lang");
const initial =
  (!location.pathname.startsWith("/admin") &&
  (requested === "zh-CN" || requested === "en-US")
    ? requested
    : null) ??
  localStorage.getItem(langKey) ??
  (navigator.language.startsWith("zh") ? "zh-CN" : "en-US");
i18n.init({
  lng: initial,
  resources: { "zh-CN": { translation: zh }, "en-US": { translation: en } },
  fallbackLng: "zh-CN",
  interpolation: { escapeValue: false },
});
document.documentElement.lang = i18n.language;
export const t = (key: string) => (i18n.exists(key) ? i18n.t(key) : key);
export const lang = () => i18n.language;
export const bilingual = (a: string, b: string) =>
  lang() === "en-US" ? b || a : a || b;
export async function setLang(l: string) {
  localStorage.setItem(langKey, l);
  await i18n.changeLanguage(l);
  document.documentElement.lang = l;
}
export const money = (v: number, c: string) =>
  new Intl.NumberFormat(lang(), { style: "currency", currency: c }).format(
    v / 100,
  );
export const dataSize = (n: number) => {
  if (n > 0 && n < 0.01) return +(n * 1048576).toFixed(2) + " B";
  const gib = +(n / 1024).toFixed(2);
  return n < 1024 || (Number.isInteger(gib) && gib * 1024 !== n)
    ? +n.toFixed(2) + " MiB"
    : gib + " GiB";
};
export function eventText(kind: string, message: string) {
  const amount = /^(-?\d+) (CNY|USD)$/.exec(message);
  if (amount && ["credit", "topup", "checkin", "redeem"].includes(kind))
    return t(kind) + " · " + money(Number(amount[1]), amount[2]);
  if (
    /^\d+$/.test(message) &&
    ["paid", "refunded", "processing", "reply"].includes(kind)
  )
    return (
      t(kind) +
      " · " +
      t(kind === "reply" ? "tickets" : "order") +
      " " +
      fmtID(Number(message))
    );
  return message ? t(kind) + " · " + message : t(kind);
}
let tz = "UTC";
export const zone = (z: string) => {
  tz = z;
};
export const date = (v: string) =>
  v
    ? new Intl.DateTimeFormat(lang(), {
        timeZone: tz,
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(v))
    : "—";
export const pass: Field = ["password", "password", "", "password"];
export const reason: Field = ["note", "reason"];
export const amount: Field = ["amount", "cents", 100, "number"];
export const fmtID = (v: number) => "#" + String(v).padStart(5, "0");
export function download(name: string, data: unknown) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.download = name + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 500);
}
export async function call(
  action: string,
  body?: Body,
  params?: URLSearchParams,
): Promise<Result & State> {
  if (action === "pay") {
    const v = await call("intent", body);
    return call("confirm", { ...body, ...(v as unknown as Body) });
  }
  const resp = await fetch(
    "/api/" +
      area +
      "/" +
      (action
        ? "action/" + action
        : "state" + (params ? "?" + params.toString() : "")),
    {
      method: action ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-Panel": "local" },
      body: action ? JSON.stringify(body ?? {}) : undefined,
      signal: AbortSignal.timeout(16000),
    },
  );
  const v = await resp.json();
  if (!resp.ok) {
    const msg = ["password", "login", "coupon", "closed"].includes(v.error)
      ? v.error + "Error"
      : v.error;
    throw Error(
      (i18n.exists(msg) ? t(msg) : t("failed")) +
        (v.trace ? " · " + v.trace : ""),
    );
  }
  return v;
}
const variants = cva("btn", {
  variants: {
    variant: {
      primary: "primary",
      outline: "outlineBtn",
      ghost: "ghost",
      danger: "danger",
    },
  },
  defaultVariants: { variant: "primary" },
});
export function Button({
  variant,
  asChild,
  className,
  ...props
}: ComponentProps<"button"> & {
  variant?: "primary" | "outline" | "ghost" | "danger";
  asChild?: boolean;
}) {
  const C = asChild ? Slot : "button";
  return <C className={clsx(variants({ variant }), className)} {...props} />;
}
export function Badge({ label }: { label: string }) {
  const good = [
    "paid",
    "active",
    "normal",
    "onSale",
    "captured",
    "available",
    "sandbox",
    "verified",
    "current",
    "done",
    "cleared",
    "deliveredLocal",
    "answered",
  ].includes(label);
  const bad = [
    "down",
    "paused",
    "revoked",
    "expired",
    "invalidLicense",
    "exhausted",
  ].includes(label);
  return (
    <span className={clsx("badge", good ? "ok" : bad ? "bad" : "warn")}>
      {t(label)}
    </span>
  );
}
export function Panel({
  title,
  tools,
  children,
}: {
  title: string;
  tools?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <header>
        <h2>{t(title)}</h2>
        {tools}
      </header>
      {children}
    </section>
  );
}
export function Table({
  heads,
  rows,
}: {
  heads: string[];
  rows: ReactNode[][];
}) {
  return rows.length ? (
    <div
      className="tableWrap"
      tabIndex={0}
      role="region"
      aria-label={heads.map(t).join(", ")}
    >
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th scope="col" key={h}>
                {t(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} data-label={t(heads[j])}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="empty">{t("empty")}</p>
  );
}
export function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <section className="stats">
      {items.map(([k, v]) => (
        <div key={k}>
          <span>{t(k)}</span>
          <strong>{v}</strong>
        </div>
      ))}
    </section>
  );
}
function TermPrices({ grid, base }: { grid: string; base: number }) {
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    grid === "-" || !grid
      ? {}
      : Object.fromEntries(grid.split(",").map((v) => v.trim().split("="))),
  );
  return (
    <fieldset>
      <legend>{t("termPrices")}</legend>
      <div className="termGrid">
        {[1, 3, 6, 12, 24, 36].map((m) => (
          <label key={m}>
            {m === 1
              ? t("priceOne")
              : t("priceMonth").replace("{n}", String(m))}
            <input
              type="number"
              min={1}
              step={1}
              max={100000000}
              disabled={base === m}
              placeholder={base === m ? t("basePrice") : ""}
              value={base === m ? "" : (prices[m] ?? "")}
              onChange={(e) => setPrices({ ...prices, [m]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <input
        type="hidden"
        name="grid"
        value={
          Object.entries(prices)
            .filter(([m, v]) => Number(m) !== base && v)
            .map(([m, v]) => m + "=" + v)
            .join(",") || "-"
        }
      />
      <small>{t("bindNote")}</small>
    </fieldset>
  );
}
export function Fields({ fields }: { fields: Field[] }) {
  const [base, setBase] = useState(() =>
    Number(fields.find(([k]) => k === "months")?.[2] ?? 1),
  );
  return (
    <fieldset className="fields">
      {fields.map(([name, label, v = "", type = "text"]) =>
        name === "grid" ? (
          <TermPrices base={base} key={name} grid={String(v)} />
        ) : (
          <label key={name}>
            {t(label)}
            {Array.isArray(type) ? (
              <select name={name} defaultValue={String(v)}>
                {type.map((x) => (
                  <option key={x} value={x}>
                    {x === "en-US"
                      ? "English"
                      : x === "zh-CN"
                        ? "简体中文"
                        : t(x)}
                  </option>
                ))}
              </select>
            ) : type === "textarea" ? (
              <textarea maxLength={4000} name={name} defaultValue={String(v)} />
            ) : type === "checkbox" ? (
              <input name={name} type="checkbox" defaultChecked={Boolean(v)} />
            ) : (
              <input
                name={name}
                type={type}
                onChange={
                  name === "months"
                    ? (e) => setBase(e.target.valueAsNumber)
                    : undefined
                }
                defaultValue={String(v)}
                autoComplete={
                  type === "password"
                    ? label === "newPass" || name === "newPassword"
                      ? "new-password"
                      : "current-password"
                    : type === "email"
                      ? "email"
                      : ["factor", "code"].includes(label)
                        ? "one-time-code"
                        : "off"
                }
                required={
                  label !== "shareList" &&
                  ![
                    "coupon",
                    "link",
                    "uidOpt",
                    "codeOpt",
                    "segment",
                    "category",
                    "categoryEn",
                    "region",
                    "displayName",
                    "displayEn",
                    "carrier",
                    "icon",
                    "headline",
                    "headlineEn",
                  ].includes(name)
                }
                maxLength={label === "shareList" ? 655 : 255}
              />
            )}
          </label>
        ),
      )}
    </fieldset>
  );
}
export function values(form: HTMLFormElement, fields: Field[]) {
  const body: Body = {};
  const data = new FormData(form);
  for (const [k, , , typ] of fields) {
    const val = String(data.get(k) ?? "");
    body[k] =
      typ === "checkbox" ? data.has(k) : typ === "number" ? Number(val) : val;
  }
  return body;
}
export function Secret({ value }: { value: string }) {
  const [copied, set] = useState(false);
  return (
    <div className="secret">
      <code>{value}</code>
      <Button
        type="button"
        variant="outline"
        aria-label={t("copy")}
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          set(true);
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}
export function Modal({
  cmd,
  finish,
}: {
  cmd: Command;
  finish: (reload: boolean) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<Result>();
  const [opener] = useState(() => document.activeElement);
  const fields = cmd.fields ?? [];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (result || !cmd.action) {
      finish(!!result);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await call(cmd.action, {
        ...cmd.data,
        ...values(e.currentTarget, fields),
      });
      if (res.secret && !cmd.after) setResult(res);
      else {
        finish(true);
        cmd.after?.(res);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={() => {
        if (!busy) finish(!!result);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal"
          onCloseAutoFocus={(e) => {
            if (opener instanceof HTMLElement && opener.isConnected) {
              e.preventDefault();
              opener.focus();
            }
          }}
        >
          <Dialog.Title>{t(cmd.title)}</Dialog.Title>
          <Dialog.Close asChild>
            <Button className="x" variant="ghost" aria-label={t("close")}>
              <X />
            </Button>
          </Dialog.Close>
          <Dialog.Description>
            {result ? t("copySecret") : cmd.hint || ""}
          </Dialog.Description>
          <form onSubmit={submit}>
            {result?.secret ? (
              <Secret value={result.secret} />
            ) : (
              <Fields fields={fields} />
            )}
            {error && <p role="alert">{error}</p>}
            <footer>
              <Button disabled={busy}>
                {busy
                  ? t("loading")
                  : result || !cmd.action
                    ? t("close")
                    : t("yes")}
              </Button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
