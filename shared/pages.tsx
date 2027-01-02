import { useState } from "react";
import {
  Button,
  Badge,
  Panel,
  Table,
  money,
  date,
  area,
  bilingual,
  fmtID,
  pass,
  reason,
  t,
  download,
} from "./ui";
import type { PageProps, Order } from "./model";
const admin = area === "admin";
export function Orders({
  s,
  ask,
  brief = false,
}: {
  s: PageProps["s"];
  ask: PageProps["ask"];
  brief?: boolean;
}) {
  const [receipt, view] = useState<Order>();
  const [filter, setFilter] = useState("");
  const orders = (s.orders ?? []).filter((o) => !filter || filter === o.status);
  const finance = ["owner", "finance"].includes(s.me![0].role);
  const actions = (o: Order) => {
    const data = { id: o.id };
    const due = o.amount - (o.part_paid ?? 0);
    const hint = fmtID(o.id) + " · " + money(due, o.currency);
    return (
      <div className="actions">
        {!admin && o.status === "pending" && (
          <>
            {due > 1 &&
              (s.wallet ?? []).some(
                (x) => x.currency === o.currency && x.balance > 0,
              ) && (
                <Button
                  variant="outline"
                  onClick={() =>
                    ask({
                      title: "deposit",
                      action: "deposit",
                      data: { id: o.id, key: crypto.randomUUID() },
                      hint: t("depositHelp") + " / " + hint,
                      fields: [["amount", "cents", undefined, "number"]],
                    })
                  }
                >
                  {t("deposit")}
                </Button>
              )}
            {(s.integration
              ? ["balance", "cancel"]
              : ["pay", "balance", "delay", "cancel"]
            ).map((a) => (
              <Button
                key={a}
                variant={
                  a === (s.integration ? "balance" : "pay")
                    ? "primary"
                    : "outline"
                }
                onClick={() =>
                  ask({
                    action: a === "delay" ? "pay" : a,
                    title: a,
                    data: { ...data, kind: a },
                    hint:
                      hint +
                      " · " +
                      t(s.integration ? "balanceHint" : "orderHint"),
                  })
                }
              >
                {t(a)}
              </Button>
            ))}
          </>
        )}
        {admin && finance && o.status === "processing" && (
          <Button
            onClick={() =>
              ask({ title: "fulfill", action: "fulfill", data, hint })
            }
          >
            {t("fulfill")}
          </Button>
        )}
        {admin && finance && ["paid", "processing"].includes(o.status) && (
          <Button
            variant="danger"
            onClick={() =>
              ask({
                action: "refund",
                title: "refund",
                fields: [reason, pass],
                data,
                hint,
              })
            }
          >
            {t("refund")}
          </Button>
        )}
        {!s.integration &&
          admin &&
          finance &&
          ["paid", "closed"].includes(o.status) && (
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  action: "extra",
                  title: "extra",
                  hint: t("alertText") + " · " + hint,
                  data,
                  fields: [reason, pass],
                })
              }
            >
              {t("extra")}
            </Button>
          )}
        {!admin &&
          ["paid", "processing"].includes(o.status) &&
          !s.refunds?.some((x) => x.oid === o.id) && (
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  title: "requestRefund",
                  action: "requestRefund",
                  data,
                  fields: [reason],
                  hint,
                })
              }
            >
              {t("requestRefund")}
            </Button>
          )}
        {o.paid_at && (
          <Button variant="outline" onClick={() => view(o)}>
            {t("receipt")}
          </Button>
        )}
      </div>
    );
  };
  return (
    <>
      {receipt && (
        <article className="receipt">
          <Button
            variant="outline"
            onClick={() =>
              download("receipt-" + receipt.id, {
                ...receipt,
                label: t("receipt"),
                plan: bilingual(receipt.snapshot.name, receipt.snapshot.en),
                formatted: money(receipt.amount, receipt.currency),
                date: date(receipt.paid_at),
                refund: s.refunds?.find((x) => x.oid === receipt.id),
              })
            }
          >
            {t("downloadData")}
          </Button>
          <Panel
            title="receipt"
            tools={
              <Button variant="ghost" onClick={() => view(undefined)}>
                {t("close")}
              </Button>
            }
          >
            <h3>
              {s.settings[0].name} · {fmtID(receipt.id)}
            </h3>
            <p>
              {date(receipt.paid_at)} ·{" "}
              {bilingual(receipt.snapshot.name, receipt.snapshot.en)} ·{" "}
              {t(receipt.status)} ·{" "}
              {receipt.snapshot.addon
                ? t(receipt.kind === "reset" ? "quotaReset" : "pack")
                : receipt.snapshot.product === "lifetime"
                  ? t("lifetime")
                  : receipt.snapshot.months + " " + t("month")}
            </p>
            <h2>{money(receipt.amount, receipt.currency)}</h2>
            <p>{t(s.integration ? "balanceHint" : "orderHint")}</p>
            <Button onClick={() => window.print()}>{t("print")}</Button>
          </Panel>
        </article>
      )}
      <Panel
        title={brief ? "latest" : "orders"}
        tools={
          !brief && (
            <select
              aria-label={t("status")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {["", "pending", "processing", "paid", "refunded", "closed"].map(
                (k) => (
                  <option key={k} value={k}>
                    {t(k || "unlimited")}
                  </option>
                ),
              )}
            </select>
          )
        }
      >
        <div>
          {orders.slice(0, brief ? 5 : 200).map((o) => (
            <div className="orderRow" key={o.id}>
              <div>
                <b>{bilingual(o.snapshot.name, o.snapshot.en)}</b>
                <small>
                  {t(o.kind === "reset" ? "quotaReset" : o.kind)}{" "}
                  {o.snapshot.addon
                    ? ""
                    : o.snapshot.product === "lifetime"
                      ? t("lifetime")
                      : o.snapshot.months + " " + t("month")}{" "}
                  · {fmtID(o.id)} · {date(o.created)}{" "}
                  {admin ? " · UID " + o.uid : ""}
                </small>
              </div>
              <strong>{money(o.amount, o.currency)}</strong>
              {!!o.snapshot.upgrade_credit && (
                <small>
                  {t("upgradeCredit")}{" "}
                  {money(o.snapshot.upgrade_credit, o.currency)}
                </small>
              )}
              {!!o.part_paid && (
                <small>
                  {t("walletPart")} {money(o.part_paid, o.currency)}
                  {o.status === "pending" && (
                    <>
                      {" "}
                      / {t("dueNow")}{" "}
                      {money(o.amount - o.part_paid, o.currency)}
                    </>
                  )}
                </small>
              )}
              <Badge label={o.status} />
              {!brief && actions(o)}
            </div>
          ))}
          {!orders.length && <p className="empty">{t("empty")}</p>}
        </div>
      </Panel>
    </>
  );
}
export function Tickets({ s, ask }: PageProps) {
  const [filter, filterBy] = useState("allCases");
  const tickets = s.tickets?.filter(
    (x) =>
      filter === "allCases" ||
      (filter === "mine" ? x.assignee === s.me![0].id : x.status === filter),
  );

  const [id, choose] = useState(0),
    selected = tickets?.find((v) => v.id === id) ?? tickets?.[0];
  return (
    <div className="cols">
      <Panel
        title="tickets"
        tools={
          !admin && (
            <Button
              onClick={() =>
                ask({
                  action: "ticket",
                  title: "ticket",
                  fields: [
                    ["name", "title"],
                    ["text", "body", "", "textarea"],
                    ["attachment", "attachment", "", "textarea"],
                  ],
                  after: (v) => choose(v.id!),
                })
              }
            >
              {t("ticket")}
            </Button>
          )
        }
      >
        {admin && (
          <select
            aria-label={t("status")}
            value={filter}
            onChange={(e) => filterBy(e.target.value)}
          >
            {["allCases", "mine", "open", "answered", "closed"].map((x) => (
              <option key={x} value={x}>
                {t(x)}
              </option>
            ))}
          </select>
        )}
        {tickets?.map((x) => (
          <button key={x.id} className="line" onClick={() => choose(x.id)}>
            <span>
              <b>{x.subject}</b>
              <small>
                {date(x.updated)}{" "}
                {admin &&
                  " · " +
                    (s.agents?.find((a) => a.id === x.assignee)?.email ||
                      t("unassigned"))}
              </small>
            </span>
            <Badge label={x.status} />
          </button>
        ))}
        {!tickets?.length && <p className="empty">{t("empty")}</p>}
      </Panel>
      {selected && (
        <Panel
          title={fmtID(selected.id)}
          tools={
            <Button
              variant="outline"
              onClick={() => {
                const a = selected.status === "closed" ? "reopen" : "close";
                ask({
                  action: a,
                  title: a,
                  data: { id: selected.id },
                  hint: selected.subject,
                });
              }}
            >
              {t(selected.status === "closed" ? "reopen" : "close")}
            </Button>
          }
        >
          <h3>{selected.subject}</h3>
          {admin && (
            <div className="actions">
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    action: "assign",
                    title: "assign",
                    data: { id: selected.id },
                    fields: [["uid", "staff", s.me![0].id, "number"]],
                    hint: s.agents
                      ?.map((a) => a.id + " · " + a.email)
                      .join(" / "),
                  })
                }
              >
                {t("assign")}
              </Button>
              {s.assets
                .filter((x) => x.kind === "snippet" && x.active)
                .map((x) => (
                  <Button
                    key={x.id}
                    variant="outline"
                    onClick={() =>
                      ask({
                        action: "reply",
                        title: "reply",
                        hint:
                          selected.status === "closed"
                            ? t(admin ? "replyClosedStaff" : "replyClosed")
                            : undefined,
                        data: { id: selected.id },
                        fields: [
                          [
                            "text",
                            "body",
                            bilingual(x.body, x.body_en),
                            "textarea",
                          ],
                        ],
                      })
                    }
                  >
                    {bilingual(x.name, x.en)}
                  </Button>
                ))}
            </div>
          )}
          {selected.replies.map((x) => (
            <div className="comment" key={x.id}>
              <small>
                {t(x.role)} · {date(x.created)}{" "}
                {x.internal ? t("internalNote") : ""}
              </small>
              {x.body}
              {x.attachment && (
                <Button
                  variant="outline"
                  onClick={() =>
                    download("ticket-" + x.id, { text: x.attachment })
                  }
                >
                  {t("getAttachment")}
                </Button>
              )}
            </div>
          ))}
          <Button
            onClick={() =>
              ask({
                action: "reply",
                title: "reply",
                hint:
                  selected.status === "closed"
                    ? t(admin ? "replyClosedStaff" : "replyClosed")
                    : undefined,
                data: { id: selected.id },
                fields: admin
                  ? [
                      ["text", "body", "", "textarea"],
                      ["internal", "internalNote", false, "checkbox"],
                    ]
                  : [
                      ["text", "body", "", "textarea"],
                      ["attachment", "attachment", "", "textarea"],
                    ],
              })
            }
          >
            {t("reply")}
          </Button>
        </Panel>
      )}
    </div>
  );
}
export function Account({ s, ask }: PageProps) {
  const me = s.me![0];
  return (
    <>
      <Panel title="account">
        <div className="between">
          <h3>{me.email}</h3>
          <Badge label={me.role} />
        </div>
        <p>
          {date(me.created)} · {me.zone} · {t("mfa")}{" "}
          {t(me.mfa ? "active" : "notReady")}
        </p>
        <div className="actions">
          <Button
            onClick={() =>
              ask({
                title: "preferences",
                action: "preferences",
                fields: [
                  ["zone", "zone", me.zone],
                  ["lang", "language", me.lang, ["zh-CN", "en-US"]],
                  ["marketing", "marketingOpt", me.marketing, "checkbox"],
                ],
                after: () => location.reload(),
              })
            }
          >
            {t("preferences")}
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              ask({
                action: "mfa",
                title: "mfa",
                fields: [pass],
                after: (res) =>
                  ask({
                    action: "mfa",
                    title: "backup",
                    hint: t("verification") + "\n" + res.secret,
                    data: { secret: res.secret! },
                    fields: [pass, ["code", "code"]],
                  }),
              })
            }
          >
            {t("mfa")}
          </Button>
          {!admin && (
            <Button
              variant="outline"
              onClick={() =>
                download("account", {
                  me,
                  orders: s.orders,
                  periods: s.periods,
                  ledger: s.ledger,
                })
              }
            >
              {t("downloadData")}
            </Button>
          )}
          {!admin && (
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  title: me.closure_requested ? "withdraw" : "closure",
                  action: "closure",
                  data: { enabled: !me.closure_requested },
                  hint: t("closureNote"),
                  fields: [pass],
                })
              }
            >
              {t(me.closure_requested ? "withdraw" : "closure")}
            </Button>
          )}
        </div>
      </Panel>
      <Panel
        title="session"
        tools={
          <Button
            variant="danger"
            onClick={() =>
              ask({
                action: "sessions",
                title: "sessions",
                fields: [pass],
                after: () => location.reload(),
              })
            }
          >
            {t("sessions")}
          </Button>
        }
      >
        <Table
          heads={["created", "expires", "status"]}
          rows={s.sessions!.map((v) => [
            date(v.created),
            date(v.expires),
            v.current ? (
              t("current")
            ) : (
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    action: "forget",
                    title: "forget",
                    hint: date(v.created),
                    data: { id: v.sid },
                  })
                }
              >
                {t("forget")}
              </Button>
            ),
          ])}
        />
      </Panel>
    </>
  );
}
export function Ledger({ s }: { s: PageProps["s"] }) {
  return (
    <Panel
      title="ledger"
      tools={
        <Button variant="outline" onClick={() => download("ledger", s.ledger)}>
          {t("downloadData")}
        </Button>
      }
    >
      <Table
        heads={["time", "order", "UID", "action", "amount", "notes"]}
        rows={
          s.ledger?.map((l) => [
            date(l.created),
            l.oid ? fmtID(l.oid) : "—",
            l.uid,
            t(l.kind),
            money(l.amount, l.currency),
            l.note,
          ]) ?? []
        }
      />
    </Panel>
  );
}
