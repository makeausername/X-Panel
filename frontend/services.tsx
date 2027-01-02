import { useState } from "react";
import {
  ArrowDownToLine,
  TabletSmartphone,
  Laptop,
  QrCode,
  CircleCheck,
} from "lucide-react";
import {
  Button,
  Panel,
  Badge,
  Stats,
  Table,
  t,
  bilingual,
  pass,
  date,
  amount,
  money,
  Secret,
  lang,
} from "../shared/ui";
import { Records } from "../shared/operations";
import type { PageProps, Result, Field } from "../shared/model";
export function WalletPage({ s, ask }: PageProps) {
  return (
    <>
      <Stats
        items={
          s.wallet?.length
            ? s.wallet.map((x) => [x.currency, money(x.balance, x.currency)])
            : [["wallet", "—"]]
        }
      />
      <Panel title="walletPage">
        <div className="actions">
          {!s.integration && (
            <Button
              onClick={() =>
                ask({
                  action: "topup",
                  title: "topup",
                  data: { key: crypto.randomUUID() },
                  fields: [
                    amount,
                    ["currency", "currency", "CNY", ["CNY", "USD"]],
                  ],
                  hint: t("orderHint"),
                })
              }
            >
              {t("topup")}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() =>
              ask({
                action: "redeem",
                title: "redeem",
                fields: [["code", "cardCode", "", "password"]],
              })
            }
          >
            {t("redeem")}
          </Button>
          {s.settings[0].bonus > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  action: "checkin",
                  title: "checkin",
                  hint: money(s.settings[0].bonus, "CNY") + " · UTC",
                })
              }
            >
              {t("checkin")}
            </Button>
          )}
        </div>
      </Panel>
    </>
  );
}
function platform() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "Windows";
}
export function Clients({ s, go }: PageProps) {
  const [os, select] = useState(platform);
  const assets = s.assets.filter((x) => x.platform === os);
  return (
    <Panel
      title="clients"
      tools={
        <select
          aria-label={t("platform")}
          value={os}
          onChange={(e) => select(e.target.value)}
        >
          {["Windows", "macOS", "iOS", "Android", "Linux"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      }
    >
      {assets.map((x) => (
        <article key={x.id} className="caseItem">
          <h3>
            {bilingual(x.name, x.en)} · {x.version}
          </h3>
          <p>{bilingual(x.body, x.body_en)}</p>
          <small>SHA-256 · {x.checksum}</small>
          <div className="actions">
            <Button asChild>
              <a href={x.link} target="_blank" rel="noreferrer">
                {t("download")}
              </a>
            </Button>
          </div>
        </article>
      ))}
      {!assets.length && (
        <>
          <p>{t(s.integration ? "testGuide" : "noLink")}</p>
          <Button variant="outline" onClick={() => go("supportPage")}>
            {t("supportPage")}
          </Button>
        </>
      )}
    </Panel>
  );
}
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
type ClientKind = (typeof clientKinds)[number];
async function download(
  kind: ClientKind,
  secret: string,
  suffix = "",
  attempt = 0,
): Promise<File> {
  const response = await fetch(
    "/api/user/subscription?format=" + kind + suffix,
    {
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: { Authorization: "Bearer " + secret },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (
    response.status === 409 &&
    /^&protocol=(vision|reality)(&|$)/.test(suffix) &&
    attempt < 14
  ) {
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return download(kind, secret, suffix, attempt + 1);
  }
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("application/octet-stream")
  )
    throw Error();
  const a = document.createElement("a");
  const blob = await response.blob();
  a.href = URL.createObjectURL(blob);
  a.download =
    "xpanel-" +
    kind +
    "." +
    {
      "mihomo-live": "yaml",
      v2ray: "txt",
      mihomo: "yaml",
      "sing-box": "json",
      vless: "txt",
      trojan: "txt",
      ss: "txt",
      sip002: "txt",
      sip008: "json",
      json: "json",
      v2rayjson: "json",
    }[kind];
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return new File([blob], a.download, { type: blob.type });
}
export function Connect({ s, ask, go }: PageProps) {
  const os = platform();
  const [client, pick] = useState<ClientKind>(
    os === "iOS" ? "sing-box" : "mihomo-live",
  );
  const [protocol, setProtocol] = useState("vless");
  const [server, setServer] = useState(0);
  const devices = s.devices ?? [];
  const [selected, select] = useState<number | undefined>();
  const device =
    selected === undefined
      ? devices[0]
      : devices.find((x) => x.id === selected);
  const a = s.services?.[0];
  const [status, show] = useState("");
  const [busy, pending] = useState(false);
  const [saved, keep] = useState<Result>();
  const [portable, offer] = useState<{
    file: File;
    device?: number;
    kind: string;
  }>();
  if (!a) return null;
  const fixed =
    client === "trojan"
      ? "trojan"
      : ["ss", "sip002", "sip008"].includes(client)
        ? "ss"
        : "";
  const vlessOnly = ["v2ray", "vless"].includes(client);
  const native = ["vision", "reality"].includes(protocol);
  const showNative =
    native || s.locations?.some((n) => n.native_enabled && n.available);
  const active = fixed || protocol;
  const options = (s.locations ?? []).filter(
    (n) =>
      n.available &&
      n.stream &&
      (!native || n.native_enabled) &&
      (active === "vless" || n.multi),
  );
  const available = options.filter((n) => !server || n.id === server).length;
  const suffix =
    (active === "vless" ? "" : "&protocol=" + active) +
    (server ? "&node=" + server : "");
  function chooseClient(next: ClientKind) {
    pick(next);
    setProtocol("vless");
    setServer(0);
    show("");
  }
  const create = !device && devices.length < a.devices;
  const replace = !!device?.issued && !device.reusable;
  const ok = available > 0 && !s.me?.[0].suspended && (create || !!device);
  const Icon = ["Android", "iOS"].includes(os) ? TabletSmartphone : Laptop;
  const field: Field = ["name", "device", os];
  async function save(secret: string) {
    pending(true);
    try {
      offer(undefined);
      const file = await download(client, secret, suffix);
      if (file && navigator.canShare?.({ files: [file] }))
        offer({ file, device: device?.id, kind: client + suffix });
      show("clientSaved");
    } catch {
      show("feedError");
    } finally {
      pending(false);
    }
  }
  function start() {
    if (saved?.secret && saved.device === device?.id) {
      void save(saved.secret);
      return;
    }
    ask({
      title: replace ? "replaceProfile" : "downloadSetup",
      action: "feed",
      hint: replace
        ? t("deviceWarning")
        : t(device?.reusable ? "existingProfile" : "firstSetup"),
      fields: create ? [field, pass] : [pass],
      data: { device: device?.id ?? 0, kind: device?.reusable ? "resume" : "" },
      after: (v) => {
        select(v.device);
        keep(v);
        if (v.secret) void save(v.secret);
      },
    });
  }
  return (
    <Panel
      title="connectNow"
      tools={
        <Button variant="ghost" onClick={() => go("guide")}>
          {t("clients")}
        </Button>
      }
    >
      <div className="setupGrid">
        <label>
          <span>
            <Icon size={17} />
            {t("device")}
          </span>
          <select
            disabled={busy}
            value={device?.id ?? 0}
            onChange={(e) => {
              select(+e.target.value);
              keep(undefined);
              show("");
            }}
          >
            {devices.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
            {devices.length < a.devices && (
              <option value={0}>
                {t("addHere")} · {os}
              </option>
            )}
          </select>
        </label>
        <label>
          <span>
            <Laptop size={17} />
            {t("chooseApp")}
          </span>
          <select
            disabled={busy}
            value={client}
            onChange={(e) => {
              chooseClient(e.target.value as ClientKind);
            }}
          >
            {clientKinds.slice(0, 5).map((k) => (
              <option value={k} key={k}>
                {t(k)}
              </option>
            ))}
            <optgroup label={t("routeFormats")}>
              {clientKinds.slice(5).map((k) => (
                <option key={k} value={k}>
                  {t(k)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <Button disabled={!ok || busy} onClick={start}>
          <ArrowDownToLine />
          {t(
            busy
              ? "loading"
              : replace && saved?.device !== device?.id
                ? "replaceProfile"
                : "downloadSetup",
          )}
        </Button>
      </div>
      {portable &&
        device?.linked &&
        portable.device === device.id &&
        portable.kind === client + suffix &&
        status === "clientSaved" && (
          <Button
            variant="outline"
            onClick={() => {
              void navigator.share({ files: [portable.file] }).catch((e) => {
                if (e.name !== "AbortError") show("shareFallback");
              });
            }}
          >
            {t("openWith")}
          </Button>
        )}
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
                show("");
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
                show("");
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
      {saved?.secret && saved.device === device?.id && saved.url && (
        <details className="advanced">
          <summary>{t("headerAddress")}</summary>
          <p>{t("feedHelp")}</p>
          <Secret
            value={
              saved.url +
              "?format=" +
              (client === "mihomo-live" ? "provider" : client) +
              suffix
            }
          />
          <details>
            <summary>{t("showKey")}</summary>
            <Secret value={saved.secret} />
          </details>
        </details>
      )}
      <p className="setupHelp">
        {!available
          ? t("clientPending")
          : t(client === "mihomo-live" ? "autoGuide" : "fileGuide")}
      </p>
      {status && (
        <p role="status" className="setupHelp">
          {status === "clientSaved" && <CircleCheck size={16} />}
          {t(status)}
        </p>
      )}
      <div className="actions">
        <Button variant="outline" onClick={() => go("devices")}>
          {t("devices")}
        </Button>
        <Button variant="ghost" onClick={() => go("subscriptions")}>
          {t("lineList")}
        </Button>
      </div>
      <details className="advanced">
        <summary>
          <QrCode size={16} />
          {t("otherPhone")}
        </summary>
        <p>{t("scanHelp")}</p>
        <img
          loading="lazy"
          className="shareCode"
          width="192"
          height="192"
          alt={t("otherPhone")}
          src={"/api/user/state?qr=connect&lang=" + lang()}
        />
      </details>
    </Panel>
  );
}
export function Subscriptions(props: PageProps) {
  const { s, ask, go } = props;
  const [profile, set] = useState<Result>(),
    [format, setFormat] = useState("json"),
    [status, show] = useState(""),
    [busy, pending] = useState(false);
  const devices = s.devices ?? [],
    [selection, choose] = useState(0);
  const device = devices.find((x) => x.id === selection)?.id ?? devices[0]?.id;
  async function test(upload = false) {
    if (!profile?.endpoint || !profile.token || busy) return;
    pending(true);
    show("");
    try {
      const r = await fetch(profile.endpoint, {
        method: "POST",
        body: upload ? new Uint8Array(1048576) : undefined,
        credentials: "omit",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + profile.token,
          "X-Device": String(profile.device),
        },
        signal: AbortSignal.timeout(15000),
      });
      if (
        upload
          ? r.status !== 204
          : !r.ok || (await r.arrayBuffer()).byteLength !== 1048576
      )
        throw Error();
      show(upload ? "uploadDone" : "contentOK");
    } catch {
      show("testFailed");
    } finally {
      pending(false);
    }
  }
  async function downloadClient(kind: "mihomo" | "sing-box" | "vless") {
    if (!profile?.secret || busy) return;
    pending(true);
    show("");
    try {
      await download(kind, profile.secret);
      show("clientSaved");
    } catch {
      show("feedError");
    } finally {
      pending(false);
    }
  }
  async function refresh() {
    if (!profile?.url || !profile.secret || busy) return;
    pending(true);
    show("");
    try {
      const res = await fetch("/api/user/subscription", {
        headers: { Authorization: "Bearer " + profile.secret },
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw Error();
      const update: Result = await res.json();
      if (
        !update.nodes?.length ||
        update.device !== profile.device ||
        !update.token
      )
        throw Error();
      const selected =
        update.nodes.find((n) => n.endpoint === profile.endpoint) ??
        update.nodes[0];
      set((current) =>
        current?.secret === profile.secret
          ? { ...profile, ...update, endpoint: selected.endpoint }
          : current,
      );
      show("feedUpdated");
    } catch {
      show("feedError");
    } finally {
      pending(false);
    }
  }
  function save() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([profile!.secret!], { type: "text/plain" }),
    );
    a.download = (s.integration ? "x-panel-test." : "x-panel-local.") + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <Connect {...props} />
      <Panel
        title="subscriptions"
        tools={
          <Button variant="outline" onClick={() => go("guide")}>
            {t("clients")}
          </Button>
        }
      >
        <details className="advanced">
          <summary>{t("manualSetup")}</summary>
          <p>{t(s.integration ? "networkProfile" : "profileHint")}</p>
          {!s.services?.length ? (
            <Button onClick={() => go("shop")}>{t("shop")}</Button>
          ) : !device ? (
            <Button onClick={() => go("devices")}>{t("devices")}</Button>
          ) : (
            <div className="actions">
              <select
                aria-label={t("devices")}
                value={device}
                onChange={(e) => {
                  set(undefined);
                  choose(+e.target.value);
                }}
              >
                {devices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
              <select
                aria-label={t("format")}
                value={format}
                onChange={(e) => {
                  set(undefined);
                  setFormat(e.target.value);
                }}
              >
                <option value="json">JSON</option>
                <option value="yaml">YAML</option>
              </select>
              <Button
                variant="outline"
                disabled={!s.locations?.some((x) => x.available)}
                onClick={() =>
                  ask({
                    title: "feed",
                    action: "feed",
                    fields: [pass],
                    hint: t("deviceWarning"),
                    data: { device },
                    after: (v) => {
                      set({ ...v, endpoint: v.nodes?.[0]?.endpoint });
                      show("syncHint");
                    },
                  })
                }
              >
                {t("feed")}
              </Button>
              {devices.find((x) => x.id === device)?.issued && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    ask({
                      title: "revokeDevice",
                      action: "revokeDevice",
                      hint: t("revokeHint"),
                      fields: [pass],
                      data: { device },
                      after: () => set(undefined),
                    })
                  }
                >
                  {t("revokeDevice")}
                </Button>
              )}
            </div>
          )}
        </details>
        <h3>{t("lineList")}</h3>
        <Table
          heads={[
            "name",
            "region",
            "carrier",
            "multiplier",
            "status",
            "probeTime",
            "action",
          ]}
          rows={(s.locations ?? []).map((x) => [
            bilingual(x.display_name, x.display_en) || x.name,
            x.region || "—",
            x.carrier || "—",
            x.rate / 100 + "×",
            <Badge
              label={
                x.maintenance
                  ? "maintenance"
                  : !x.fresh
                    ? "down"
                    : !x.synced
                      ? "syncPending"
                      : !x.observed
                        ? "unknown"
                        : x.reachable
                          ? x.available
                            ? "normal"
                            : "limit"
                          : "down"
              }
            />,
            x.checked ? date(x.checked) : "—",
            <Button
              variant="outline"
              disabled={
                !device ||
                !x.available ||
                !x.fresh ||
                x.maintenance ||
                !x.synced ||
                !x.observed ||
                !x.reachable
              }
              onClick={() =>
                ask({
                  title: "profileIssue",
                  action: "profile",
                  hint: t("diagnosticInfo"),
                  fields: [pass],
                  data: { node: x.id, device, kind: format },
                  after: (v) => {
                    set(v);
                    show("syncHint");
                  },
                })
              }
            >
              {t("profileIssue")}
            </Button>,
          ])}
        />
      </Panel>
      {profile?.secret && profile.device === device && (
        <Panel
          title={
            profile.url
              ? "feed"
              : s.integration
                ? "integrationFile"
                : "localFile"
          }
        >
          {profile.url && (
            <>
              <p>{t("feedHelp")}</p>
              <div className="actions">
                <select
                  aria-label={t("node")}
                  value={profile.endpoint}
                  disabled={busy}
                  onChange={(e) =>
                    set({ ...profile, endpoint: e.target.value })
                  }
                >
                  {profile.nodes?.map((n) => (
                    <option key={n.id} value={n.endpoint}>
                      {n.name}
                    </option>
                  ))}
                </select>
                <Button variant="outline" disabled={busy} onClick={refresh}>
                  {t("refreshFeed")}
                </Button>
              </div>
              {profile.nodes?.some((n) => n.stream) ? (
                <>
                  <h3>{t("clientProfiles")}</h3>
                  <p>{t("clientTarget")}</p>
                  <div className="actions">
                    {(["mihomo", "sing-box", "vless"] as const).map((kind) => (
                      <Button
                        key={kind}
                        disabled={busy}
                        variant="outline"
                        onClick={() => downloadClient(kind)}
                      >
                        {t(kind)}
                      </Button>
                    ))}
                  </div>
                  <p>{t("clientPrivate")}</p>
                </>
              ) : (
                <p>{t("clientPending")}</p>
              )}
              <p>{t("headerAddress")}</p>
              <Secret value={profile.url + "?format=auto"} />
              <p>{t("refreshKey")}</p>
            </>
          )}
          <details className="advanced">
            <summary>{t("showKey")}</summary>
            <Secret value={profile.secret} />
          </details>
          <div className="actions">
            {!profile.url && <Button onClick={save}>{t("download")}</Button>}
            <Button variant="outline" disabled={busy} onClick={() => test()}>
              {t(busy ? "loading" : "testTransfer")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => test(true)}
            >
              {t("testUpload")}
            </Button>
            <Button variant="ghost" onClick={() => set(undefined)}>
              {t("close")}
            </Button>
          </div>
          <p role="status">{t(status)}</p>
        </Panel>
      )}
      <Records {...props} />
    </>
  );
}
