import { useState } from "react";
import {
  Button,
  Badge,
  Panel,
  Table,
  Stats,
  pass,
  amount,
  t,
  bilingual,
  date,
  money,
  dataSize,
  eventText,
  download,
  call,
} from "../shared/ui";
import type { PageProps, Field, Account, NodeInfo } from "../shared/model";
import { Records } from "../shared/operations";
const num = (key: string, label: string, v: number): Field => [
  key,
  label,
  v,
  "number",
];
const usd: Field = ["currency", "currency", "CNY", ["CNY", "USD"]];

export function Directory({ s, ask }: PageProps) {
  const [rows, set] = useState<Account[]>(s.accounts ?? []),
    [directory, setDirectory] = useState(s),
    [query, search] = useState(""),
    [page, move] = useState(1),
    [ids, pick] = useState<number[]>([]),
    [err, error] = useState("");
  async function load(p: number) {
    try {
      const next = await call(
        "",
        undefined,
        new URLSearchParams({ view: "directory", q: query, page: String(p) }),
      );
      set(next.accounts ?? []);
      setDirectory(next);
      pick([]);
      move(p);
      error("");
    } catch (e) {
      error((e as Error).message);
    }
  }
  const ops = ["ops", "owner"].includes(s.me![0].role);
  return (
    <Panel title="directory">
      <form
        className="actions"
        onSubmit={(e) => {
          e.preventDefault();
          void load(1);
        }}
      >
        <input
          aria-label={t("search")}
          placeholder={t("search")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Button>{t("lookup")}</Button>
        <Button
          type="button"
          variant="outline"
          disabled={page <= 1}
          onClick={() => load(page - 1)}
        >
          {t("previous")}
        </Button>
        <span>{page}</span>
        <Button
          type="button"
          variant="outline"
          disabled={page * 200 >= (directory.customers ?? 0)}
          onClick={() => load(page + 1)}
        >
          {t("nextPage")}
        </Button>
      </form>
      {err && <p role="alert">{err}</p>}
      {ops && (
        <div className="actions">
          <Button
            variant="outline"
            onClick={() => pick(ids.length ? [] : rows.map((r) => r.id))}
          >
            {t(ids.length ? "clearPick" : "selectPage")}
          </Button>
          <Button
            disabled={!ids.length}
            onClick={() =>
              ask({
                title: "batch",
                action: "batch",
                hint:
                  t("batchHint") +
                  " · " +
                  ids.length +
                  "\nUID " +
                  ids.join(", "),
                fields: [
                  ["segment", "segment", "default"],
                  ["note", "tag"],
                  pass,
                ],
                data: { ids: ids.join(",") },
                after: () => void load(page),
              })
            }
          >
            {t("batch")} · {ids.length}
          </Button>
        </div>
      )}
      <Table
        heads={["UID", "email", "plan", "segment", "tag", "created", "status"]}
        rows={rows.map((x) => [
          <label>
            {ops && (
              <input
                type="checkbox"
                checked={ids.includes(x.id)}
                onChange={(e) =>
                  pick(
                    e.target.checked
                      ? [...ids, x.id]
                      : ids.filter((i) => i !== x.id),
                  )
                }
              />
            )}{" "}
            {x.id}
          </label>,
          x.email,
          (() => {
            const a = directory.services?.find((v) => v.uid === x.id);
            return a ? bilingual(a.name, a.en) : "—";
          })(),
          x.segment,
          x.tag || "—",
          date(x.created),
          <Badge label={x.suspended ? "paused" : "normal"} />,
        ])}
      />
    </Panel>
  );
}
export function Catalog({ s, ask }: PageProps) {
  return (
    <Panel title="catalog">
      <p>{t("catalogHint")}</p>
      <Table
        heads={[
          "plan",
          "category",
          "segment",
          "stock",
          "perUser",
          "rank",
          "action",
        ]}
        rows={s.plans.map((x) => [
          bilingual(x.name, x.en),
          bilingual(x.category, x.category_en) || "—",
          x.segment || "—",
          x.stock || "∞",
          x.per_user || "∞",
          x.rank,
          s.me![0].role !== "audit" && (
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  action: "catalog",
                  title: "catalog",
                  hint: bilingual(x.name, x.en) + " · " + t("catalogHint"),
                  data: { id: x.id, revision: x.revision },
                  fields: [
                    ["category", "category", x.category],
                    ["categoryEn", "categoryEn", x.category_en],
                    ["segment", "segment", x.segment],
                    num("rank", "rank", x.rank),
                    num("stock", "stock", x.stock),
                    num("perUser", "perUser", x.per_user),
                    ["trial", "trial", x.trial, "checkbox"],
                  ],
                })
              }
            >
              {t("edit")}
            </Button>
          ),
        ])}
      />
    </Panel>
  );
}
export function Cards({ s, ask }: PageProps) {
  const can = s.me![0].role !== "audit";
  return (
    <Panel
      title="giftCards"
      tools={
        can && (
          <Button
            onClick={() =>
              ask({
                title: "issue",
                action: "issue",
                hint: t("issueHint"),
                fields: [
                  amount,
                  usd,
                  num("remaining", "count", 1),
                  num("days", "days", 30),
                  pass,
                ],
              })
            }
          >
            {t("issue")}
          </Button>
        )
      }
    >
      <Table
        heads={["ID", "amount", "expires", "UID", "status", "action"]}
        rows={(s.cards ?? []).map((x) => [
          x.id,
          money(x.amount, x.currency),
          date(x.expires),
          x.uid ?? "—",
          <Badge
            label={
              x.disabled
                ? "voided"
                : x.uid
                  ? "redeemed"
                  : new Date(x.expires) < new Date()
                    ? "expired"
                    : "available"
            }
          />,
          can && !x.uid && !x.disabled && (
            <Button
              variant="danger"
              onClick={() =>
                ask({
                  action: "voidCard",
                  title: "voidCard",
                  hint: "#" + x.id,
                  data: { id: x.id },
                  fields: [pass],
                })
              }
            >
              {t("voidCard")}
            </Button>
          ),
        ])}
      />
    </Panel>
  );
}
export function Reports({ s, ask }: PageProps) {
  const policy = s.settings[0];
  const role = s.me![0].role;
  const [currency, setCurrency] = useState("");
  const [uid, search] = useState("");
  const inCurrency = (x: { currency: string }) =>
    !currency || currency === x.currency;
  return (
    <>
      {s.unconfirmed?.length ? (
        <Panel title="unconfirmed">
          <p>{t("receiptRule")}</p>
          <Table
            heads={[
              "node",
              "user",
              "device",
              "time",
              "protocol",
              "reserved",
              "action",
            ]}
            rows={s.unconfirmed.map((x) => [
              x.node,
              x.uid,
              x.device,
              date(x.claimed),
              x.transport +
                " / " +
                t(x.direction === "upload" ? "uploaded" : "downloaded"),
              x.octets + " B @ " + x.rate / 100 + "x",
              x.reviewer ? (
                x.delivered + " B / #" + x.reviewer + " / " + x.review_note
              ) : ["owner", "finance"].includes(role) ? (
                <Button
                  onClick={() =>
                    ask({
                      title: "manualReceipt",
                      action: "reconcileStream",
                      data: { id: x.node, batch: x.batch },
                      hint:
                        x.batch + " / " + x.octets + " B / " + t("receiptRule"),
                      fields: [
                        ["confirmed", "confirmedBytes", undefined, "number"],
                        ["note", "reason"],
                        pass,
                      ],
                    })
                  }
                >
                  {t("manualReceipt")}
                </Button>
              ) : (
                t("unknown")
              ),
            ])}
          />
        </Panel>
      ) : null}
      {s.lifecycle && (
        <Panel
          title="operationsRules"
          tools={
            ["owner", "ops"].includes(role) && (
              <Button
                onClick={() =>
                  ask({
                    action: "businessPolicy",
                    title: "operationsRules",
                    fields: [
                      num("remaining", "inviteLimit", policy.invite_limit),
                      num("days", "inviteDays", policy.invite_days),
                      num("hours", "refreshHours", policy.refresh_hours),
                      [
                        "kind",
                        "selectorMode",
                        policy.profile_mode,
                        ["select", "region"],
                      ],
                      pass,
                    ],
                  })
                }
              >
                {t("edit")}
              </Button>
            )
          }
        >
          <p>
            {t("selectorMode")} / {t(policy.profile_mode)} /{" "}
            {policy.refresh_hours} h
          </p>
          <details>
            <summary>
              {t("expiredPreview")} ({s.lifecycle.length})
            </summary>
            <p>{t("previewHelp")}</p>
            <Table
              heads={["user", "time"]}
              rows={s.lifecycle.map((x) => [x.id, date(x.expired)])}
            />
          </details>
        </Panel>
      )}
      {s.sales && (
        <Panel
          title="productSales"
          tools={
            <div className="actions">
              <select
                aria-label={t("currency")}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="">{t("allCurrencies")}</option>
                <option>CNY</option>
                <option>USD</option>
              </select>
              <Button
                variant="outline"
                onClick={() =>
                  download("sales", {
                    products: s.sales?.filter(inCurrency),
                    daily: s.daily?.filter(inCurrency),
                  })
                }
              >
                {t("downloadData")}
              </Button>
            </div>
          }
        >
          <Table
            heads={["plan", "count", "buyers", "amount"]}
            rows={s.sales
              .filter(inCurrency)
              .map((x) => [
                x.plan,
                x.sold,
                x.buyers,
                money(x.total, x.currency),
              ])}
          />
        </Panel>
      )}
      {s.growth && (
        <Panel title="growth">
          <Table
            heads={["time", "customers", "paused"]}
            rows={s.growth.map((x) => [x.day, x.joined, x.paused])}
          />
        </Panel>
      )}
      {s.receipts && (
        <Panel title="paymentLog">
          <Table
            heads={["order", "trace", "amount", "status", "time"]}
            rows={s.receipts.map((x) => [
              x.oid,
              x.reference,
              money(x.amount, x.currency),
              <Badge label={x.status} />,
              date(x.created),
            ])}
          />
        </Panel>
      )}
      {s.logins && (
        <Panel
          title="loginLog"
          tools={
            <input
              aria-label={t("filterUID")}
              placeholder={t("filterUID")}
              value={uid}
              onChange={(e) => search(e.target.value.trim())}
            />
          }
        >
          <Table
            heads={["UID", "time"]}
            rows={s.logins
              .filter((x) => !uid || String(x.uid) === uid)
              .map((x) => [x.uid, date(x.created)])}
          />
        </Panel>
      )}
    </>
  );
}
function supportsClient(n: NodeInfo) {
  return ["0.5.0", "0.6.0", "0.7.0", "0.8.0", "0.9.0"].includes(n.build);
}
export function health(n: NodeInfo) {
  if (n.revoked) return "revoked";
  if (!n.enrolled) return "wait";
  if (n.maintenance) return "maintenance";
  if (!n.fresh) return "unknown";
  if (!n.running || (n.observed && !n.reachable) || n.revision !== n.applied)
    return "down";
  return n.observed ? "normal" : "unknown";
}
export function unusedHosts(s: PageProps["s"]) {
  return s.edgeHosts?.filter((name) => !s.nodes?.some((n) => n.name === name));
}
export function Network(props: PageProps) {
  const hosts = unusedHosts(props.s);
  const [term, setTerm] = useState("");
  const [mode, setMode] = useState("allLines");
  const rows = (props.s.nodes ?? []).filter((n) => {
    const text = [
      n.name,
      n.region,
      n.carrier,
      n.group_name,
      n.shared_groups,
      n.build,
    ]
      .join(" ")
      .toLocaleLowerCase();
    if (!text.includes(term.trim().toLocaleLowerCase())) return false;
    switch (mode) {
      case "needAction":
        return health(n) !== "normal" || n.backlog + n.pending > 0;
      case "syncPending":
        return n.applied !== n.revision;
      case "backlog":
        return n.pending + n.backlog > 0;
      case "multiOnly":
        return ["0.7.0", "0.8.0", "0.9.0"].includes(n.build);
      case "streamLegacy":
        return !supportsClient(n);
      default:
        return true;
    }
  });

  const { s, ask } = props;
  const can = ["owner", "tech"].includes(s.me![0].role);
  return (
    <>
      <Stats
        items={[
          ["nodes", s.nodes!.length],
          ["activeAccounts", s.activity?.[0]?.accounts ?? 0],
          ["activeStreams", s.activity?.[0]?.streams ?? 0],
          ["activeSources", s.activity?.[0]?.sources ?? 0],
          ["recentDevices", s.online?.length ?? 0],
          ["backlog", s.nodes!.reduce((v, x) => v + x.pending + x.backlog, 0)],
        ]}
      />
      <Panel title="fleet">
        <p>{t("fleetHint")}</p>
        <div className="actions">
          <input
            type="search"
            aria-label={t("lineSearch")}
            placeholder={t("lineSearch")}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <select
            aria-label={t("status")}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {[
              "allLines",
              "needAction",
              "syncPending",
              "backlog",
              "streamLegacy",
              "multiOnly",
            ].map((k) => (
              <option key={k} value={k}>
                {t(k)}
              </option>
            ))}
          </select>
          <small role="status">
            {rows.length} / {s.nodes!.length}
          </small>
        </div>
        {!rows.length && <p className="empty">{t("empty")}</p>}
        {rows.map((n) => (
          <article className="caseItem" key={n.id}>
            <div className="between">
              <h3>
                {n.name} · {n.region || "—"} {n.carrier}
              </h3>
              <Badge label={health(n)} />
            </div>
            <div className="dataStrip">
              {[
                ["version", n.build || "—"],
                [
                  "groupAccess",
                  (n.all_groups
                    ? t("allGroups")
                    : [n.group_name, n.shared_groups]
                        .filter(Boolean)
                        .join(", ")) +
                    " · ≥ L" +
                    n.min_level,
                ],
                [
                  "coreState",
                  !n.native_enabled
                    ? t("baseOnly")
                    : !n.fresh || !n.native_ready
                      ? t("corePending")
                      : t("coreSynced"),
                ],
                [
                  "connections",
                  n.fresh && n.connections != null
                    ? n.connections
                    : t("unknown"),
                ],
                [
                  "engines",
                  [n.xray_ready, n.box_ready]
                    .map((ok) =>
                      !n.native_enabled || !n.fresh
                        ? t("unknown")
                        : t(ok ? "coreSynced" : "corePending"),
                    )
                    .join(" / "),
                ],
                [
                  "clientProfiles",
                  t(
                    ["0.7.0", "0.8.0", "0.9.0"].includes(n.build)
                      ? "multiReady"
                      : supportsClient(n)
                        ? "streamReady"
                        : "streamLegacy",
                  ),
                ],
                [
                  "probeSource",
                  n.observed
                    ? t(
                        n.probe_source === "external"
                          ? "externalProbe"
                          : "internalProbe",
                      ) +
                      " · " +
                      n.latency +
                      " ms"
                    : "—",
                ],
                [
                  "nativeSlots",
                  (n.native_count ?? 0) +
                    " / 2048" +
                    (n.native_overflow ? " · " + t("nativeOverflow") : ""),
                ],
                ["memory", dataSize(Math.round(n.memory / 1048576))],
                ["cpuTime", n.cpu_ms + " ms"],
                [
                  "freeSpace",
                  n.disk_free
                    ? dataSize(Math.floor(n.disk_free / 1048576))
                    : "—",
                ],
                [
                  "rawUsage",
                  dataSize(n.raw_mib) +
                    " / " +
                    (n.capacity ? dataSize(n.capacity) : "∞"),
                ],
                ["multiplier", n.rate / 100 + "×"],
                ["cost", money(n.cost, "USD")],
                ["expires", n.retired_at ? date(n.retired_at) : "—"],
                ["recentDevices", n.recent],
              ].map(([key, value]) => (
                <div key={key}>
                  <small>{t(String(key))}</small>
                  <b>{value}</b>
                </div>
              ))}
            </div>
            {can &&
              (!n.revoked ||
                (s.integration && s.edgeHosts?.includes(n.name))) && (
                <div className="actions">
                  {!n.revoked && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          title: "nodeAccess",
                          action: "nodeAccess",
                          hint: n.name + " · " + t("nodeAccessHint"),
                          data: { id: n.id, revision: n.revision },
                          fields: [
                            ["level", "minLevel", n.min_level, "number"],
                            ["enabled", "allGroups", n.all_groups, "checkbox"],
                            pass,
                          ],
                        })
                      }
                    >
                      {t("nodeAccess")}
                    </Button>
                  )}
                  {!n.revoked && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          title: "shareGroups",
                          action: "shareGroups",
                          hint: n.name + " · " + t("shareHelp"),
                          data: { id: n.id, revision: n.revision },
                          fields: [
                            ["text", "shareList", n.shared_groups],
                            pass,
                          ],
                        })
                      }
                    >
                      {t("shareGroups")}
                    </Button>
                  )}
                  {!n.revoked && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          title: "metadata",
                          action: "metadata",
                          data: { id: n.id },
                          hint: n.name + " · " + t("fleetHint"),
                          fields: [
                            ["displayName", "displayCN", n.display_name],
                            ["displayEn", "displayEN", n.display_en],
                            num("resetDay", "nodeCalendar", n.reset_day),
                            ["region", "region", n.region],
                            ["carrier", "carrier", n.carrier],
                            num("rank", "rank", n.priority),
                            num("rate", "rateUnits", n.rate),
                            num("cost", "costUnits", n.cost),
                            num("capacity", "capacity", n.capacity),
                            num(
                              "days",
                              "retireDays",
                              n.retired_at
                                ? Math.max(
                                    1,
                                    Math.ceil(
                                      (Date.parse(n.retired_at) - Date.now()) /
                                        86400000,
                                    ),
                                  )
                                : 0,
                            ),
                            pass,
                          ],
                        })
                      }
                    >
                      {t("metadata")}
                    </Button>
                  )}
                  {!n.revoked && (!s.integration || !!hosts?.length) && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          title: "cloneNode",
                          action: "cloneNode",
                          data: { id: n.id },
                          fields: [
                            [
                              "name",
                              "name",
                              hosts?.[0] ?? n.name + " 2",
                              hosts,
                            ],
                            pass,
                          ],
                          hint: t("enrollHint"),
                        })
                      }
                    >
                      {t("cloneNode")}
                    </Button>
                  )}
                  {n.name !== "Local 01" && (
                    <Button
                      variant="danger"
                      onClick={() =>
                        ask({
                          title: "renewNode",
                          action: "renewNode",
                          data: { id: n.id },
                          fields: [pass],
                          hint: t("renewHint"),
                        })
                      }
                    >
                      {t("renewNode")}
                    </Button>
                  )}
                </div>
              )}
          </article>
        ))}
      </Panel>
      <Panel title="recentDevices">
        <Table
          heads={["ID", "UID", "device", "time"]}
          rows={(s.online ?? []).map((x) => [
            x.node,
            x.uid,
            x.device,
            date(x.seen),
          ])}
        />
      </Panel>
      <Records {...props} />
    </>
  );
}
export function Jobs({ s, ask }: PageProps) {
  const p = s.policySettings![0];
  return (
    <>
      <Panel
        title="channelSetup"
        tools={
          <Button
            variant="outline"
            onClick={() =>
              ask({
                title: "channelSetup",
                action: "channelSetup",
                hint: t("channelNote"),
                fields: [
                  [
                    "gateway",
                    "paymentDriver",
                    p.gateway || "unconfigured",
                    [
                      "unconfigured",
                      "Epay",
                      "AlipayF2F",
                      "Stripe",
                      "PayPal",
                      "Cryptomus",
                      "Smogate",
                    ],
                  ],
                  [
                    "mailer",
                    "mailDriver",
                    p.mailer || "unconfigured",
                    [
                      "unconfigured",
                      "SMTP",
                      "Resend",
                      "SES",
                      "Mailgun",
                      "SendGrid",
                      "Postmark",
                      "Postal",
                      "AlibabaCloud",
                      "Mailchimp",
                    ],
                  ],
                  pass,
                ],
              })
            }
          >
            {t("edit")}
          </Button>
        }
      >
        <p>
          {t(p.gateway || "unconfigured")} · {t(p.mailer || "unconfigured")}
        </p>
        <p>{t("channelNote")}</p>
      </Panel>
      <Panel
        title="policySettings"
        tools={
          <Button
            variant="outline"
            onClick={() =>
              ask({
                title: "policySettings",
                action: "policySettings",
                fields: [
                  num("threshold", "threshold", p.threshold),
                  num("reward", "rewardPercent", p.reward),
                  ["firstOnly", "firstOnly", p.first_only, "checkbox"],
                  num("rewardDays", "dayBonus", p.reward_days),
                  num("bonus", "bonus", p.bonus),
                  ["segment", "signupGroup", p.signup_group],
                  ["inviteOnly", "inviteOnly", p.signup_invite, "checkbox"],
                  ["channel", "channelName", p.channels, ["mail", "telegram"]],
                  pass,
                ],
              })
            }
          >
            {t("edit")}
          </Button>
        }
      >
        <p>{t("localDeliveryHint")}</p>
        <div className="dataStrip">
          {[
            ["threshold", p.threshold + "%"],
            ["rewardPercent", p.reward_days ? "—" : p.reward + "%"],
            ["dayBonus", p.reward_days],
            ["signupGroup", p.signup_group],
            ["channelName", t(p.channels)],
            ["cleanupCount", s.cleanupCount],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{t(String(k))}</small>
              <b>{v}</b>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="tasks">
        <Table
          heads={[
            "jobName",
            "status",
            "lastRun",
            "due",
            "affected",
            "failures",
            "action",
          ]}
          rows={s.tasks!.map((x) => [
            t(x.name),
            <Badge
              label={
                x.enabled
                  ? x.status === "pending"
                    ? "waitingJob"
                    : x.status
                  : "disabled"
              }
            />,
            x.last_run ? date(x.last_run) : "—",
            date(x.due),
            x.affected,
            x.failures,
            <div className="actions">
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    action: "schedule",
                    title: "schedule",
                    hint: t(x.name),
                    fields: [
                      num("amount", "minutes", x.minutes),
                      ["enabled", "enabledTask", x.enabled, "checkbox"],
                      pass,
                    ],
                    data: { kind: x.name },
                  })
                }
              >
                {t("schedule")}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    action: "job",
                    title: "runJob",
                    hint:
                      t(x.name) +
                      (x.name === "cleanup" ? " · " + s.cleanupCount : ""),
                    data: { kind: x.name },
                    fields: [pass],
                  })
                }
              >
                {t("runJob")}
              </Button>
            </div>,
          ])}
        />
      </Panel>
      <Panel
        title="outbox"
        tools={
          <Button
            onClick={() =>
              ask({
                title: "testDelivery",
                action: "testDelivery",
                fields: [pass],
                hint: t("localDeliveryHint"),
              })
            }
          >
            {t("testDelivery")}
          </Button>
        }
      >
        <Table
          heads={[
            "time",
            "UID",
            "channelName",
            "language",
            "body",
            "status",
            "action",
          ]}
          rows={s.outbox!.map((x) => [
            date(x.created),
            x.uid,
            t(x.channel),
            x.lang,
            eventText(x.kind, x.message),
            <Badge label={x.status === "pending" ? "waitingJob" : x.status} />,
            x.attempts < 5 && x.status !== "pending" && (
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    title: "retryMail",
                    action: "retryMail",
                    fields: [pass],
                    data: { id: x.id },
                  })
                }
              >
                {t("retryMail")}
              </Button>
            ),
          ])}
        />
      </Panel>
    </>
  );
}
