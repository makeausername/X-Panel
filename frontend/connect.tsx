import { useRef, useState, useEffect } from "react";
import {
  Copy,
  ExternalLink,
  Router,
  Laptop,
  TabletSmartphone,
  QrCode,
  ArrowDownToLine,
} from "lucide-react";
import { t, Button, Panel, bilingual, pass, call } from "../shared/ui";
import type { PageProps, Result } from "../shared/model";
const clientKinds = [
  "mihomo-live",
  "sing-box",
  "v2ray",
  "mihomo",
  "vless",
  "v2rayjson",
  "trojan",
  "ss",
  "sip002",
  "sip008",
  "json",
] as const;
export type ClientKind = (typeof clientKinds)[number];
const systems = [
  "Windows",
  "macOS",
  "Linux",
  "Android",
  "iOS",
  "Router",
] as const;
type OS = (typeof systems)[number];
export function platform(): OS {
  const ua = navigator.userAgent;
  if (
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Mac/i.test(ua) && navigator.maxTouchPoints > 0)
  )
    return "iOS";
  if (/Android/i.test(ua)) return "Android";
  if (/Mac/i.test(ua)) return "macOS";
  if (/Linux|CrOS/i.test(ua)) return "Linux";
  return "Windows";
}

type Method = "open" | "copy" | "qr" | "download";
type Client = ClientKind | "shadowrocket" | "v2rayng" | "auto";
type Ticket = {
  device: number;
  url: string;
  qr: string;
  expires: number;
  scope: string;
};
const recommended = (os: OS): Client =>
  os === "iOS" ? "shadowrocket" : "mihomo-live";
function targetApp(os: OS, app: Client) {
  if (app === "mihomo-live")
    return os === "Router"
      ? "OpenClash"
      : os === "Android"
        ? "Clash Meta for Android"
        : os === "iOS"
          ? "Mihomo"
          : "Clash Verge Rev";
  if (app === "auto") return t("universalLink");
  if (app === "shadowrocket") return "Shadowrocket";
  if (app === "v2rayng") return "v2rayNG";
  return t(app);
}
function appLink(os: OS, app: Client, url: string, name: string) {
  const src = encodeURIComponent(url),
    label = encodeURIComponent(name);
  if (os === "Router") return "";
  if (app === "sing-box")
    return "sing-box://import-remote-profile?url=" + src + "#" + label;
  if (app === "shadowrocket")
    return "shadowrocket://add/sub://" + btoa(url) + "?remark=" + label;
  if (app === "v2rayng") return "v2rayng://install-config/?url=" + src;
  if ((app === "mihomo-live" || app === "mihomo") && os !== "iOS")
    return "clash://install-config?url=" + src + "&name=" + label;
  return "";
}

async function fetchImport(link: string, native: boolean, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(link, {
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    if (
      response.ok &&
      response.headers.get("content-type")?.includes("application/octet-stream")
    )
      return response;
    await response.body?.cancel();
    if (!native || response.status !== 409 || attempt >= 14) throw Error();
    await new Promise((r) => setTimeout(r, 1000));
  }
}
export function Connect({ s, ask, go }: PageProps) {
  const [os, setOS] = useState<OS>(platform);
  const [app, pick] = useState<Client>(() => recommended(os));
  const [protocol, setProtocol] = useState("vless");
  const [server, setServer] = useState(0);
  const [manual, select] = useState(0);
  const [custom, customize] = useState(false);
  const [ticket, keep] = useState<Ticket>();
  const [proof, unlock] = useState<{
    target: string;
    device: number;
    until: number;
  }>();
  const [status, show] = useState("");
  const [mode, reveal] = useState<"qr" | "manual" | "">("");
  const [busy, pending] = useState(false);
  const [file, offer] = useState<File>();
  const [minutes, tick] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!ticket) return;
    const update = () => {
      const left = ticket.expires - Date.now();
      tick(Math.max(0, Math.ceil(left / 60000)));
      if (left <= 0) {
        keep(undefined);
        show("importExpired");
        reveal("");
        offer(undefined);
      }
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => clearInterval(id);
  }, [ticket]);
  const a = s.services?.[0];
  if (!a)
    return (
      <Panel title="subscriptions">
        <Button onClick={() => go("shop")}>{t("shop")}</Button>
      </Panel>
    );
  const devices = s.devices ?? [];
  const osLabel = (v: OS) =>
    v === "Router" ? t("routerOS") : v === "iOS" ? "iOS / iPadOS" : v;
  const client: ClientKind =
    app === "auto" || app === "shadowrocket" || app === "v2rayng"
      ? "v2ray"
      : app;
  const fixed =
    client === "trojan"
      ? "trojan"
      : ["ss", "sip002", "sip008"].includes(client)
        ? "ss"
        : "";
  const vlessOnly = ["v2ray", "vless"].includes(client);
  const active = fixed || protocol;
  const native = active === "vision" || active === "reality";
  const showNative =
    native || s.locations?.some((n) => n.native_enabled && n.available);
  const options = (s.locations ?? []).filter(
    (n) =>
      n.available &&
      n.stream &&
      (!native || n.native_enabled) &&
      (active === "vless" || n.multi),
  );
  const available = options.filter((n) => !server || n.id === server).length;
  const target = os + "/" + manual;
  const scope = [target, app, active, server].join("/");
  const current = ticket?.scope.startsWith(scope + "/") ? ticket : undefined;
  const primary = devices.find((d) => d.sub_primary);
  const reuse = devices.filter((x) => x.reusable || !x.issued);
  const full = devices.length >= a.devices && !primary && !manual && !current;
  const ok =
    !!available &&
    !s.me?.[0].suspended &&
    !s.me?.[0].subscription_paused &&
    !full &&
    (!manual || reuse.some((d) => d.id === manual));
  const Icon =
    os === "iOS" || os === "Android"
      ? TabletSmartphone
      : os === "Router"
        ? Router
        : Laptop;
  const apps: Client[] = [
    recommended(os),
    ...(os === "iOS"
      ? ["sing-box" as const]
      : os === "Android"
        ? ["v2rayng" as const]
        : []),
    "auto",
    ...clientKinds.filter(
      (k) => k !== recommended(os) && !(os === "iOS" && k === "sing-box"),
    ),
  ];
  const canOpen = !!appLink(os, app, "", "");
  const title = s.settings[0].name;
  const clear = () => {
    show("");
    reveal("");
    offer(undefined);
    keep(undefined);
  };
  function chooseClient(next: Client) {
    pick(next);
    setProtocol("vless");
    setServer(0);
    clear();
  }
  async function useTicket(method: Method, value: Ticket, waitForSync = false) {
    const controller = new AbortController();
    activeRequest.current = controller;
    pending(true);
    show("");
    reveal("");
    try {
      if (waitForSync || method === "download") {
        const r = await fetchImport(value.url, native, controller.signal);
        if (method === "download") {
          const blob = await r.blob();
          if (!mounted.current) return;
          const name =
            r.headers
              .get("content-disposition")
              ?.match(/filename=(xpanel-[a-z0-9-]+\.(?:yaml|txt|json))/)?.[1] ??
            "xpanel.txt";
          const a = document.createElement("a");
          a.download = name;
          a.href = URL.createObjectURL(blob);
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1500);
          const local = new File([blob], name, { type: blob.type });
          if (navigator.canShare?.({ files: [local] })) offer(local);
          show("clientSaved");
          return;
        }
        await r.body?.cancel();
      }
      if (!mounted.current) return;
      if (method === "qr") {
        reveal("qr");
        return;
      }
      if (method === "copy") {
        try {
          await navigator.clipboard.writeText(value.url);
          show("linkCopied");
        } catch {
          reveal("manual");
          show("manualCopy");
        }
        return;
      }
      const uri = appLink(os, app, value.url, title);
      if (!uri) return;
      show("openHelp");
      const link = document.createElement("a");
      link.href = uri;
      link.rel = "noreferrer";
      link.click();
    } catch {
      show(method === "open" ? "openHelp" : "feedError");
    } finally {
      pending(false);
    }
  }
  function start(method: Method) {
    if (!ok || busy) return;
    const kind =
      !custom && (method === "copy" || method === "qr") ? "auto" : app;
    if (
      current &&
      current.scope === scope + "/" + kind &&
      (method !== "qr" || current.qr) &&
      current.expires > Date.now()
    ) {
      void useTicket(method, current, native);
      return;
    }
    const data = {
      device: manual,
      platform: os,
      kind,
      compact: method !== "qr",
      transport: active,
      node: server,
    };
    const done = (result: Result, verified: boolean) => {
      if (!mounted.current) return;
      if (
        !result.url?.startsWith(location.origin + "/sub/") ||
        !result.device ||
        (method === "qr" && !result.qr) ||
        !result.ttl
      ) {
        show("feedError");
        return;
      }
      const value = {
        device: result.device,
        url: result.url,
        qr: result.qr ?? "",
        expires: Date.now() + result.ttl * 1000 - 2000,
        scope: scope + "/" + kind,
      };
      keep(value);
      if (verified)
        unlock({ target, device: value.device, until: value.expires });
      void useTicket(method, value, !result.ready);
    };
    function verify() {
      ask({
        title: "verifyImport",
        action: "prepareSubscription",
        fields: [pass],
        hint: !custom
          ? t("privateLinkHint")
          : osLabel(os) +
            " · " +
            targetApp(os, app) +
            " — " +
            t(
              manual && reuse.find((d) => d.id === manual)?.reusable
                ? "existingProfile"
                : "autoEnrollHelp",
            ),
        data,
        after: (v) => done(v, true),
      });
    }
    if (proof?.target === target && proof.until > Date.now()) {
      pending(true);
      void call("prepareSubscription", {
        ...data,
        device: proof.device,
        accepted: true,
      })
        .then((v) => done(v, false))
        .catch(() => {
          pending(false);
          unlock(undefined);
          if (mounted.current) verify();
        });
    } else verify();
  }

  return (
    <Panel
      title="subscriptions"
      tools={
        <Button variant="ghost" onClick={() => go("guide")}>
          {t("clients")}
        </Button>
      }
    >
      {s.me?.[0].subscription_paused && (
        <p role="status">{t("subscriptionPaused")}</p>
      )}
      <div className="importActions">
        <Button
          variant="primary"
          data-import="copy"
          disabled={busy || !ok}
          onClick={() => start("copy")}
        >
          <Copy />
          {t("copySubscription")}
        </Button>

        {canOpen && (
          <Button
            variant="outline"
            data-import="open"
            disabled={busy || !ok}
            onClick={() => start("open")}
          >
            <ExternalLink />
            {t("importApp").replace("{app}", targetApp(os, app))}
          </Button>
        )}
        <Button
          variant="outline"
          data-import="qr"
          disabled={busy || !ok}
          aria-expanded={mode === "qr"}
          onClick={() => (mode === "qr" ? reveal("") : start("qr"))}
        >
          <QrCode />
          {t("importQR")}
        </Button>
      </div>
      <div role="status" aria-live="polite" className="importFeedback">
        {busy ? t(native ? "nativeWait" : "loading") : status ? t(status) : ""}
      </div>
      {current && mode === "qr" && (
        <div className="importQR">
          <img
            className="shareCode"
            width="208"
            height="208"
            alt={t("importQR")}
            src={"data:image/png;base64," + current.qr}
          />
          <p>{t("scanPrivate")}</p>
        </div>
      )}
      {current && mode === "manual" && (
        <input
          readOnly
          aria-label={t("copySubscription")}
          value={current.url}
          onFocus={(e) => e.target.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
      {current && status === "openHelp" && canOpen && (
        <a
          className="btn outlineBtn"
          referrerPolicy="no-referrer"
          href={appLink(os, app, current.url, title)}
        >
          {t("retryImport")}
        </a>
      )}
      {file && (
        <Button
          variant="outline"
          onClick={() =>
            void navigator.share({ files: [file] }).catch((e) => {
              if (e.name !== "AbortError") show("shareFallback");
            })
          }
        >
          {t("openWith")}
        </Button>
      )}
      <p className="setupHelp">
        {current
          ? t("ticketTime").replace("{minutes}", String(minutes))
          : t("linkPrivacy")}
      </p>
      {!available && !s.me?.[0].subscription_paused && (
        <p role="status">
          {t((a.billed ?? a.used) >= a.quota ? "quotaHelp" : "clientPending")}
        </p>
      )}
      {s.integration && <small className="testScope">{t("targetScope")}</small>}
      <details
        className="advanced clientSetup"
        open={full || custom}
        onToggle={(e) => {
          if (full && !e.currentTarget.open) {
            e.currentTarget.open = true;
            return;
          }
          customize(e.currentTarget.open);
          if (!e.currentTarget.open) {
            setOS(platform());
            chooseClient(recommended(platform()));
            select(0);
          }
        }}
      >
        <summary>{t("moreClients")}</summary>
        <div className="setupGrid connectionChoices">
          <label>
            <span>
              <Icon size={17} />
              {t("deviceOS")}
              {os === platform() && (
                <small className="setupFlag">{t("thisSystem")}</small>
              )}
            </span>
            <select
              value={os}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value as OS;
                setOS(next);
                select(0);
                chooseClient(recommended(next));
              }}
            >
              {systems.map((v) => (
                <option key={v} value={v}>
                  {osLabel(v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              <Laptop size={17} />
              {t("chooseApp")}
              {app === recommended(os) && (
                <small className="setupFlag">{t("recommendedApp")}</small>
              )}
            </span>
            <select
              value={app}
              disabled={busy}
              onChange={(e) => chooseClient(e.target.value as Client)}
            >
              {apps.slice(0, 4).map((v) => (
                <option key={v} value={v}>
                  {targetApp(os, v)}
                </option>
              ))}
              <optgroup label={t("routeFormats")}>
                {apps.slice(4).map((v) => (
                  <option key={v} value={v}>
                    {targetApp(os, v)}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>
        <Button
          variant="outline"
          data-import="download"
          disabled={busy || !ok}
          onClick={() => start("download")}
        >
          <ArrowDownToLine />
          {t("downloadSetup")}
        </Button>
        <p className="setupHelp">
          {!available
            ? t("clientPending")
            : client === "mihomo-live"
              ? t("dynamicNote").replace(
                  "{hours}",
                  String(s.settings[0].refresh_hours),
                )
              : t("staticNote").replace(
                  "{hours}",
                  String(s.settings[0].refresh_hours),
                )}
        </p>
        {reuse.length > 0 && (
          <details
            className="advanced"
            open={full || manual !== 0 || undefined}
          >
            <summary>{t("existingDevice")}</summary>
            <label>
              {t("reuseHelp")}
              <select
                data-slot="existing"
                disabled={busy}
                value={manual}
                onChange={(e) => {
                  select(+e.target.value);
                  clear();
                }}
              >
                <option value={0}>{t("automaticDevice")}</option>
                {reuse.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                    {d.sub_primary ? " · " + t("primaryProfile") : ""}
                  </option>
                ))}
              </select>
            </label>
          </details>
        )}
        {full && <p className="setupHelp">{t("fullDeviceHelp")}</p>}
        <details className="advanced">
          <summary>{t("protocolOptions")}</summary>
          <div className="setupGrid">
            <label>
              <span>{t("connectionType")}</span>
              <select
                disabled={busy || !!fixed}
                value={active}
                onChange={(e) => {
                  setProtocol(e.target.value);
                  setServer(0);
                  clear();
                }}
              >
                <option value="vless">{t("protocolDefault")}</option>
                {showNative && !fixed && (
                  <>
                    <option value="vision">TCP · REALITY + Vision</option>
                    <option value="reality">TCP · REALITY</option>
                  </>
                )}
                {!vlessOnly && <option value="trojan">Trojan</option>}
                {!vlessOnly && client !== "v2rayjson" && (
                  <option value="ss">Shadowsocks</option>
                )}
              </select>
            </label>
            <label>
              <span>{t("singleServer")}</span>
              <select
                disabled={busy}
                value={server}
                onChange={(e) => {
                  setServer(+e.target.value);
                  clear();
                }}
              >
                <option value={0}>{t("availableSet")}</option>
                {server > 0 && !available && (
                  <option value={server} disabled>
                    {t("offline")}
                  </option>
                )}
                {options.map((n) => (
                  <option value={n.id} key={n.id}>
                    {bilingual(n.display_name, n.display_en) ||
                      n.region ||
                      n.name}{" "}
                    · {n.name} · {n.rate / 100}×
                  </option>
                ))}
              </select>
            </label>
          </div>
          {native && (
            <p className="setupHelp">{t(busy ? "nativeWait" : "nativeHelp")}</p>
          )}
          {active === "ss" && <p className="setupHelp">{t("protocolSS")}</p>}
        </details>
      </details>
      <div className="actions quickLinks">
        <Button variant="ghost" onClick={() => go("devices")}>
          {t("devices")}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            if (!document.getElementById("nodeList")) go("subscriptions");
            requestAnimationFrame(() => {
              const heading = document.getElementById("nodeList");
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView({ block: "start" });
            });
          }}
        >
          {t("lineList")}
        </Button>
      </div>
    </Panel>
  );
}
