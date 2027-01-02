import { Connect, platform, type ClientKind } from "./connect";
export { Connect };
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { call } from "../shared/ui";

import {
  Button,
  Panel,
  Stats,
  t,
  bilingual,
  pass,
  amount,
  money,
  Secret,
} from "../shared/ui";
import { Records } from "../shared/operations";
import type { PageProps, Result, State } from "../shared/model";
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

export function Clients({ s, go }: PageProps) {
  const [os, select] = useState<string>(platform);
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
type LocationRow = NonNullable<State["locations"]>[number];

// Account quota and suspension affect import eligibility, not node health.
function nodeHealth(n: LocationRow) {
  if (n.maintenance) return "maintenance";
  if (!n.observed || n.reachable == null || n.fresh == null) return "unknown";
  if (!n.reachable || !n.fresh) return "nodeOffline";
  return n.synced ? "nodeOnline" : "syncPending";
}
const displayName = (n: LocationRow) =>
  bilingual(n.display_name, n.display_en) || n.name;

export function NodeList({ nodes = [] }: { nodes?: State["locations"] }) {
  return (
    <section className="panel nodeOverview" aria-labelledby="nodeList">
      <h3 id="nodeList" tabIndex={-1}>
        {t("lineList")}
      </h3>
      {nodes.length ? (
        <ul className="nodeGrid">
          {nodes.map((n) => {
            const health = nodeHealth(n);
            return (
              <li key={n.id}>
                <strong dir="auto">{displayName(n)}</strong>
                <span className="nodeSignal" data-state={health}>
                  {t(health)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty">{t("noVisibleNodes")}</p>
      )}
    </section>
  );
}

export function Subscriptions(props: PageProps) {
  const [historyOpen, setHistory] = useState(false);
  const records = useQuery({
    queryKey: ["user", "records", props.s.me?.[0].id],
    enabled: historyOpen,
    queryFn: async () => {
      const data = await call(
        "",
        undefined,
        new URLSearchParams({ view: "records" }),
      );
      if (data.me?.[0]?.id !== props.s.me?.[0].id) {
        location.reload();
        throw Error(t("loginError"));
      }
      return data;
    },
  });
  const { s, ask, go } = props;
  const [profile, set] = useState<Result>(),
    [format, setFormat] = useState("json"),
    [status, show] = useState(""),
    [busy, pending] = useState(false);
  const devices = s.devices ?? [],
    [selection, choose] = useState(0);
  const [target, selectTarget] = useState(0);
  const options = (s.locations ?? []).filter(
    (x) => x.available && nodeHealth(x) === "nodeOnline",
  );
  const diagnostic = options.find((x) => x.id === target) ?? options[0];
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
      <NodeList nodes={s.locations} />
      <section className="panel subscriptionTools">
        <details
          className="advanced"
          onToggle={(e) => setHistory(e.currentTarget.open)}
        >
          <summary>{t("history")}</summary>
          <div className="recordStack">
            {records.data ? (
              <Records {...props} s={records.data} />
            ) : records.isError ? (
              <Button onClick={() => void records.refetch()}>
                {t("retry")}
              </Button>
            ) : (
              t("loading")
            )}
          </div>
        </details>
        <details className="advanced">
          <summary>{t("manualSetup")}</summary>
          <p>
            {t("activeStreams")} · {s.activity?.[0]?.streams ?? 0} ·{" "}
            {t("activeProfiles")} · {s.activity?.[0]?.profiles ?? 0} ·{" "}
            {t("activeSources")} · {s.activity?.[0]?.sources ?? 0}
          </p>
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
              {diagnostic && (
                <>
                  <select
                    aria-label={t("node")}
                    value={diagnostic.id}
                    onChange={(e) => {
                      selectTarget(+e.target.value);
                      set(undefined);
                    }}
                  >
                    {options.map((n) => (
                      <option key={n.id} value={n.id}>
                        {displayName(n)}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="outline"
                    onClick={() =>
                      ask({
                        title: "profileIssue",
                        action: "profile",
                        hint: t("diagnosticInfo"),
                        fields: [pass],
                        data: { node: diagnostic.id, device, kind: format },
                        after: (v) => {
                          set(v);
                          show("syncHint");
                        },
                      })
                    }
                  >
                    {t("profileIssue")}
                  </Button>
                </>
              )}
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
      </section>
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
    </>
  );
}
