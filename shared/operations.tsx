import { useState } from "react";
import {
  Button,
  call,
  Panel,
  Badge,
  Table,
  fmtID,
  t,
  pass,
  reason,
  date,
  area,
  dataSize,
  download,
} from "./ui";
import type { PageProps } from "./model";
const admin = area === "admin";

export function Refunds({ s, ask }: PageProps) {
  const finance = admin && ["owner", "finance"].includes(s.me![0].role);
  return (
    <Panel title="refundQueue">
      <Table
        heads={[
          "order",
          "UID",
          "time",
          "reason",
          "status",
          "decision",
          "action",
        ]}
        rows={(s.refunds ?? []).map((x) => [
          fmtID(x.oid),
          x.uid,
          date(x.created),
          x.reason,
          <Badge label={x.status} />,
          x.decision || "—",
          finance && x.status === "pending" ? (
            <div className="actions">
              {["refund", "declineRefund"].map((action) => (
                <Button
                  key={action}
                  variant="outline"
                  onClick={() =>
                    ask({
                      action,
                      title: action,
                      fields: [reason, pass],
                      hint: fmtID(x.oid) + " · " + x.reason,
                      data: { id: x.oid },
                    })
                  }
                >
                  {t(action)}
                </Button>
              ))}
            </div>
          ) : (
            "—"
          ),
        ])}
      />
    </Panel>
  );
}
export function Incidents({ s, ask }: PageProps) {
  const ops = admin && ["owner", "ops"].includes(s.me![0].role);
  return (
    <Panel
      title="reviews"
      tools={
        ops && (
          <Button
            onClick={() =>
              ask({
                title: "incident",
                action: "incident",
                fields: [["uid", "UID", 1, "number"], reason],
              })
            }
          >
            {t("incident")}
          </Button>
        )
      }
    >
      <p>{t("reviewHint")}</p>
      {!s.incidents?.length && <p className="empty">{t("empty")}</p>}
      {s.incidents?.map((x) => (
        <section className="caseItem" key={x.id}>
          <div className="between">
            <b>
              {fmtID(x.id)} · {t(x.rule)} {admin && " · UID " + x.uid}
            </b>
            <Badge label={x.status} />
          </div>
          <small>{date(x.updated)}</small>
          <p>{x.reason}</p>
          {x.appeal && (
            <p>
              <b>{t("appeal")} · </b>
              {x.appeal}
            </p>
          )}
          {x.decision && (
            <p>
              <b>{t("decision")} · </b>
              {x.decision}
            </p>
          )}
          <div className="actions">
            {!admin && ["open", "restricted"].includes(x.status) && (
              <Button
                onClick={() =>
                  ask({
                    title: "appeal",
                    action: "appeal",
                    data: { id: x.id },
                    fields: [["note", "body", "", "textarea"]],
                  })
                }
              >
                {t("appeal")}
              </Button>
            )}
            {ops &&
              x.status !== "cleared" &&
              [
                "cleared",
                ...(x.status === "appealed"
                  ? ["upheld"]
                  : x.status === "open"
                    ? ["restricted"]
                    : []),
              ].map((k) => (
                <Button
                  key={k}
                  variant={k === "cleared" ? "outline" : "danger"}
                  onClick={() =>
                    ask({
                      action: "decide",
                      title: k,
                      data: { id: x.id, kind: k },
                      fields: [reason, pass],
                      hint: fmtID(x.id) + " · UID " + x.uid,
                    })
                  }
                >
                  {t(k)}
                </Button>
              ))}
          </div>
        </section>
      ))}
    </Panel>
  );
}
export function Records({ s }: PageProps) {
  const [audit, setAudit] = useState("");
  const verify = async (happened: string) => {
    setAudit("");
    try {
      const result = await call("auditTraffic", { happened });
      setAudit(happened + " UTC · " + t("trafficDiff") + " " + result.count);
    } catch (e) {
      setAudit((e as Error).message);
    }
  };
  const [dimension, group] = useState("hourUTC");
  const summary = (s.rollups ?? []).filter((x) => x.dimension === dimension);
  const [days, setDays] = useState(7);
  const [line, setLine] = useState(0);
  const zone = s.settings[0].timezone;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(s.time));
  const cutoff = new Date(
    Date.parse(today + "T00:00:00Z") - (days - 1) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  const selected = (s.traffic ?? []).filter(
    (x) => (!line || x.node === line) && x.day.slice(0, 10) >= cutoff,
  );
  const totals = selected.reduce(
    (v, x) => [
      v[0] + x.uploaded,
      v[1] + x.downloaded,
      v[2] + x.raw_mib,
      v[3] + x.billed,
    ],
    [0, 0, 0, 0],
  );
  const names = new Map(
    (s.nodes ?? s.locations ?? []).map((x) => [x.id, x.name]),
  );
  const peak = Math.max(0, ...selected.map((x) => x.billed));

  const [uid, search] = useState("");
  return (
    <>
      <Panel
        title="historyGroups"
        tools={
          <Button
            variant="outline"
            disabled={!summary.length}
            onClick={() => download(dimension, summary)}
          >
            {t("downloadData")}
          </Button>
        }
      >
        {admin &&
          ["owner", "tech", "finance", "audit"].includes(s.me![0].role) && (
            <>
              <Button
                variant="outline"
                onClick={() =>
                  verify(
                    new Date(s.time)
                      .toISOString()
                      .slice(0, 13)
                      .replace("T", " ") + ":00",
                  )
                }
              >
                {t("reconcileHour")}
              </Button>
              <p role="status">{audit}</p>
            </>
          )}
        <select
          aria-label={t("historyGroups")}
          value={dimension}
          onChange={(e) => group(e.target.value)}
        >
          {[
            "hourUTC",
            "month",
            "protocol",
            "device",
            "node",
            ...(admin ? ["user"] : []),
          ].map((k) => (
            <option key={k} value={k}>
              {t(k)}
            </option>
          ))}
        </select>
        <p>{t("historyHelp")}</p>
        <Table
          heads={[
            dimension,
            "uploaded",
            "downloaded",
            "rawVolume",
            "chargedVolume",
            "batches",
          ]}
          rows={summary.map((x) => [
            x.bucket,
            dataSize(x.uploaded / 1048576),
            dataSize(x.downloaded / 1048576),
            dataSize(x.bytes / 1048576),
            dataSize(x.billed),
            x.batches,
          ])}
        />
      </Panel>
      <Panel
        title="trafficSummary"
        tools={
          <Button
            variant="outline"
            onClick={() => download("traffic", selected)}
          >
            {t("downloadData")}
          </Button>
        }
      >
        <p>
          {s.settings[0].timezone} · {t("trafficNote")}
        </p>
        <div className="actions">
          <select
            aria-label={t("rangeDays")}
            value={days}
            onChange={(e) => setDays(+e.target.value)}
          >
            {[1, 7, 31].map((d) => (
              <option key={d} value={d}>
                {t("range" + d)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("node")}
            value={line}
            onChange={(e) => setLine(+e.target.value)}
          >
            <option value={0}>{t("allLines")}</option>
            {[...new Set((s.traffic ?? []).map((x) => x.node))].map((id) => (
              <option key={id} value={id}>
                {names.get(id) ?? fmtID(id)}
              </option>
            ))}
          </select>
        </div>
        <div className="usageSplit">
          {["uploaded", "downloaded", "payloadData", "weightedData"].map(
            (label, i) => (
              <div key={label}>
                <small>{t(label)}</small>
                <strong>{dataSize(totals[i])}</strong>
              </div>
            ),
          )}
        </div>
        {peak > 0 && (
          <div className="usageBars" aria-label={t("weightedData")}>
            {selected.slice(0, 7).map((x) => (
              <div key={x.day + "-" + x.node}>
                <small>
                  {x.day.slice(0, 10)} · {names.get(x.node) ?? fmtID(x.node)}
                </small>
                <progress
                  max={peak}
                  value={x.billed}
                  aria-label={x.day + " " + fmtID(x.node)}
                />
                <b>{dataSize(x.billed)}</b>
              </div>
            ))}
          </div>
        )}
        <Table
          heads={[
            "time",
            "ID",
            "uploaded",
            "downloaded",
            "rawUsage",
            "charged",
            "batches",
          ]}
          rows={selected.map((x) => [
            x.day,
            x.node,
            dataSize(x.uploaded),
            dataSize(x.downloaded),
            dataSize(x.raw_mib),
            dataSize(x.billed),
            x.batches,
          ])}
        />
      </Panel>
      <Panel
        title="metering"
        tools={
          <Button variant="outline" onClick={() => download("usage", s.usage)}>
            {t("downloadData")}
          </Button>
        }
      >
        <Table
          heads={[
            "time",
            "ID",
            "UID",
            "origin",
            "devices",
            "direction",
            "rawUsage",
            "multiplier",
            "charged",
            "received",
          ]}
          rows={(s.usage ?? []).map((x) => [
            date(x.happened),
            x.node,
            x.uid,
            t(
              s.integration && x.source === "transfer"
                ? "networkTransfer"
                : x.source,
            ),
            x.device ?? "—",
            t(
              x.direction === "upload"
                ? "uploaded"
                : x.direction === "download"
                  ? "downloaded"
                  : "unknown",
            ),
            dataSize(x.raw_mib),
            x.rate / 100 + "×",
            dataSize(x.mib),
            date(x.created),
          ])}
        />
      </Panel>
      <Panel
        title="accessLog"
        tools={
          admin && (
            <input
              aria-label={t("filterUID")}
              placeholder={t("filterUID")}
              value={uid}
              onChange={(e) => search(e.target.value.trim())}
            />
          )
        }
      >
        <Table
          heads={["time", "UID", "ID", "origin"]}
          rows={(s.accesses ?? [])
            .filter((x) => !uid || String(x.uid) === uid)
            .map((x) => [date(x.created), x.uid, x.node, t(x.kind)])}
        />
      </Panel>
    </>
  );
}
export function IdentityTools({ ask, s }: PageProps) {
  const [error, set] = useState("");
  return (
    <Panel title="securityChanges">
      <div className="actions">
        <Button
          variant="outline"
          onClick={() =>
            ask({
              action: "changePassword",
              title: "changePassword",
              fields: [pass, ["newPassword", "newPass", "", "password"]],
              hint: t("sessionReset"),
            })
          }
        >
          {t("changePassword")}
        </Button>
        {!admin && !s.integration && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                action: "code",
                title: "changeEmail",
                fields: [["email", "email", "", "email"]],
                hint: t("emailHint"),
                data: { purpose: "changeEmail" },
                after: () => {
                  set(t("inboxHint"));
                },
              })
            }
          >
            {t("changeEmail")}
          </Button>
        )}
        {!admin && !s.integration && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                action: "changeEmail",
                title: "verifyEmail",
                fields: [
                  ["email", "email", "", "email"],
                  ["code", "code"],
                  pass,
                ],
                hint: t("sessionReset"),
              })
            }
          >
            {t("verifyEmail")}
          </Button>
        )}
      </div>
      {error && <p role="status">{error}</p>}
    </Panel>
  );
}
