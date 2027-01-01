import { useState } from "react";
import {
  Button,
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
  const [uid, search] = useState("");
  return (
    <>
      <Panel
        title="trafficSummary"
        tools={
          <Button
            variant="outline"
            onClick={() => download("traffic", s.traffic)}
          >
            {t("downloadData")}
          </Button>
        }
      >
        <p>
          {s.settings[0].timezone} · {t("trafficNote")}
        </p>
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
          rows={(s.traffic ?? []).map((x) => [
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
