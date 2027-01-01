import { useState } from "react";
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
} from "../shared/ui";
import { Records } from "../shared/operations";
import type { PageProps, Result } from "../shared/model";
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
export function Subscriptions(props: PageProps) {
  const { s, ask, go } = props;
  const [profile, set] = useState<Result>(),
    [format, setFormat] = useState("json"),
    [status, show] = useState(""),
    [busy, pending] = useState(false);
  const devices = s.devices ?? [],
    [selection, choose] = useState(0);
  const device = devices.find((x) => x.id === selection)?.id ?? devices[0]?.id;
  async function test() {
    if (!profile?.endpoint || !profile.token || busy) return;
    pending(true);
    show("");
    try {
      const r = await fetch(profile.endpoint, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + profile.token,
          "X-Device": String(profile.device),
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok || (await r.arrayBuffer()).byteLength !== 1048576)
        throw Error();
      show("contentOK");
    } catch {
      show("testFailed");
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
      <Panel
        title="subscriptions"
        tools={
          <Button variant="outline" onClick={() => go("guide")}>
            {t("clients")}
          </Button>
        }
      >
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
          </div>
        )}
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
            x.name,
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
                          ? "normal"
                          : "down"
              }
            />,
            x.checked ? date(x.checked) : "—",
            <Button
              variant="outline"
              disabled={
                !device ||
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
                  hint: t("deviceWarning"),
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
      {profile?.secret && (
        <Panel title={s.integration ? "integrationFile" : "localFile"}>
          <Secret value={profile.secret} />
          <div className="actions">
            <Button onClick={save}>{t("download")}</Button>
            <Button variant="outline" disabled={busy} onClick={test}>
              {t(busy ? "loading" : "testTransfer")}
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
