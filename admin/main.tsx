import {
  Cards,
  Catalog,
  Reports,
  Network,
  unusedHosts,
  health,
  Directory,
  Jobs,
} from "./operations";
import { lazy, Suspense } from "react";
const Studio = lazy(() =>
  import("./Studio").then((m) => ({ default: m.Studio })),
);
import { Library, Branding } from "./brand";
import { IdentityTools, Refunds, Incidents } from "../shared/operations";
import {
  ChartNoAxesCombined,
  BookMarked,
  ListChecks,
  ListFilter,
  Network as NetworkIcon,
  ShieldAlert,
  Tags,
  TicketCheck,
  SwatchBook,
  CreditCard,
} from "lucide-react";
import { useState } from "react";
import {
  LayoutDashboard,
  Users,
  Package,
  ReceiptText,
  Wallet,
  Server,
  LifeBuoy,
  Gift,
  Palette,
  ShieldCheck,
  History,
  Settings,
  ContactRound,
  Check,
  ArrowRight,
  Plus,
} from "lucide-react";
import { mount, type NavItem } from "../shared/app";
import { Account, Ledger, Orders, Tickets } from "../shared/pages";
import {
  Button,
  Badge,
  Panel,
  Stats,
  Table,
  t,
  bilingual,
  money,
  date,
  dataSize,
  pass,
  reason,
  amount,
  download,
  fmtID,
} from "../shared/ui";
import type { PageProps, State, Plan, Field } from "../shared/model";

function nav(s: State): NavItem[] {
  const entries: NavItem[] = [["home", LayoutDashboard]];
  if (s.accounts) entries.push(["people", Users]);
  if (s.coupons) entries.push(["plans", Package]);
  if (s.orders) entries.push(["orders", ReceiptText]);
  if (s.ledger) entries.push(["financePage", Wallet]);
  if (s.nodes) entries.push(["nodes", Server]);
  if (s.tickets) entries.push(["tickets", LifeBuoy]);
  if (s.coupons) entries.push(["marketing", Gift]);
  if (s.system) entries.push(["site", Palette], ["team", ContactRound]);
  if (s.audit) entries.push(["activity", History]);
  if (s.system) entries.push(["system", Settings]);
  if (s.accounts) entries.push(["directory", ListFilter]);
  if (s.coupons) entries.push(["catalog", Tags]);
  if (s.cards) entries.push(["giftCards", CreditCard]);
  if (s.refunds) entries.push(["refundQueue", TicketCheck]);
  if (s.growth || s.sales) entries.push(["reports", ChartNoAxesCombined]);
  if (s.nodes) entries.push(["fleet", NetworkIcon]);
  if (s.incidents) entries.push(["reviews", ShieldAlert]);
  if (s.agents || s.me?.[0].role === "ops")
    entries.push(["library", BookMarked]);
  if (s.system) entries.push(["studio", Palette]);
  if (s.system) entries.push(["branding", SwatchBook], ["tasks", ListChecks]);
  return [...entries, ["account", ShieldCheck]];
}
const currencies: Field = ["currency", "currency", "CNY", ["CNY", "USD"]];
function Admin(props: PageProps) {
  const { s, ask, page, go } = props;
  const [search, find] = useState("");
  const role = s.me![0].role,
    can = (...roles: string[]) => role === "owner" || roles.includes(role);
  const brand = s.settings[0],
    sys = s.system?.[0];
  const addPlan = (p?: Plan) =>
    ask({
      title: p ? "edit" : "create",
      action: "plan",
      data: {
        id: p?.id ?? 0,
        revision: p?.revision ?? 0,
        ...(p ? { product: p.product ?? "standard" } : {}),
      },
      fields: [
        ["name", "cn", p?.name],
        ["en", "en", p?.en],
        ["price", "cents", p?.price ?? 2500, "number"],
        ["currency", "currency", p?.currency ?? "CNY", ["CNY", "USD"]],
        ["months", "monthOptions", p?.months ?? 1, "number"],
        ...(!p
          ? [
              [
                "product",
                "productType",
                "standard",
                ["standard", "lifetime", "quotaReset"],
              ] as Field,
            ]
          : []),
        ["grid", "termPrices", p?.grid ?? "-"],
        ["ipCap", "sourceLimit", p?.ip_cap ?? 0, "number"],
        ["connectionCap", "streamLimit", p?.connection_cap ?? 0, "number"],
        ["bindHWID", "hardwareLock", p?.bind_hwid ?? false, "checkbox"],
        ["sharedSpeed", "sharedSpeed", p?.shared_speed ?? false, "checkbox"],
        ["resetDay", "planCalendar", p?.reset_day ?? 0, "number"],
        ["quota", "quota", p?.quota ?? 102400, "number"],
        ["devices", "devicesN", p?.devices ?? 3, "number"],
        ["speed", "speed", p?.speed ?? 100, "number"],
        ["group", "group", p?.group_name ?? "default"],
        ["level", "serviceLevel", p?.level ?? 0, "number"],
        ...(!p ? [["addon", "additional", false, "checkbox"] as Field] : []),
      ],
    });
  const sets: [string, boolean][] = [
    ["registration", brand.registration],
    ["payments", brand.payments],
  ];
  switch (page) {
    case "account":
      return (
        <>
          <Account {...props} />
          <IdentityTools {...props} />
        </>
      );
    case "directory":
      return <Directory {...props} />;
    case "catalog":
      return <Catalog {...props} />;
    case "reports":
      return <Reports {...props} />;
    case "fleet":
      return <Network {...props} />;
    case "reviews":
      return <Incidents {...props} />;
    case "library":
      return <Library {...props} />;
    case "studio":
      return (
        <Suspense fallback={t("loading")}>
          <Studio {...props} />
        </Suspense>
      );
    case "branding":
      return <Branding {...props} />;
    case "tasks":
      return <Jobs {...props} />;
    case "giftCards":
      return <Cards {...props} />;
    case "refundQueue":
      return <Refunds {...props} />;
    case "people":
      return (
        <Panel
          title="people"
          tools={
            <div className="actions">
              <Button variant="outline" onClick={() => go("directory")}>
                {t("directory")}
              </Button>
              <input
                aria-label={t("search")}
                placeholder={t("search")}
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </div>
          }
        >
          {s.integration && can() && (
            <div className="actions">
              <Button
                onClick={() =>
                  ask({
                    action: "testCode",
                    title: "testCode",
                    hint: t("testInbox"),
                    fields: [
                      ["email", "email", "", "email"],
                      ["purpose", "action", "register", ["register", "reset"]],
                      pass,
                    ],
                  })
                }
              >
                {t("testCode")}
              </Button>
            </div>
          )}
          <Table
            heads={["UID", "email", "tag", "status", "plan", "used", "action"]}
            rows={s
              .accounts!.filter((u) =>
                [u.email, u.id, u.tag]
                  .join(" ")
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((u) => {
                const a = s.services!.find((x) => x.uid === u.id);
                return [
                  u.id,
                  <>
                    {u.email}
                    {u.closure_requested && <small>{t("closure")}</small>}
                  </>,
                  u.tag,
                  <>
                    <Badge label={u.suspended ? "paused" : "normal"} />
                    {u.subscription_paused && (
                      <small>{t("subscriptionPaused")}</small>
                    )}
                    {u.sub_limited && (
                      <small>
                        {t("subLimited")} {date(u.sub_limited)}
                      </small>
                    )}
                  </>,
                  a ? bilingual(a.name, a.en) : "—",
                  a ? dataSize(a.used) : "—",
                  <div className="actions">
                    {can("ops") && (
                      <>
                        <Button
                          variant="outline"
                          onClick={() =>
                            ask({
                              action: "tag",
                              title: "tag",
                              fields: [["note", "tag", u.tag]],
                              data: { id: u.id },
                              hint: u.email,
                            })
                          }
                        >
                          {t("tag")}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() =>
                            ask({
                              action: "suspend",
                              title: u.suspended ? "resume" : "suspend",
                              hint: u.email,
                              data: { id: u.id, enabled: !u.suspended },
                              fields: [reason],
                            })
                          }
                        >
                          {t(u.suspended ? "resume" : "suspend")}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() =>
                            ask({
                              action: "pauseSubscription",
                              title: u.subscription_paused
                                ? "resumeSub"
                                : "pauseSub",
                              hint: u.email + " · " + t("pauseSubHint"),
                              data: {
                                id: u.id,
                                enabled: !u.subscription_paused,
                              },
                              fields: [reason, pass],
                            })
                          }
                        >
                          {t(u.subscription_paused ? "resumeSub" : "pauseSub")}
                        </Button>
                      </>
                    )}
                    {can("finance") && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          ask({
                            action: "credit",
                            title: "credit",
                            hint: u.email,
                            data: { id: u.id },
                            fields: [amount, currencies, reason, pass],
                          })
                        }
                      >
                        {t("credit")}
                      </Button>
                    )}
                  </div>,
                ];
              })}
          />
        </Panel>
      );
    case "plans":
      return (
        <Panel
          title="plans"
          tools={
            can("ops") && (
              <Button onClick={() => addPlan()}>
                <Plus />
                {t("create")}
              </Button>
            )
          }
        >
          <Table
            heads={[
              "plan",
              "price",
              "months",
              "quotaTitle",
              "devicesN",
              "group",
              "status",
              "action",
            ]}
            rows={s.plans.map((p) => [
              <>
                <b>{p.name}</b>
                <small>{p.en}</small>
              </>,
              money(p.price, p.currency),
              p.product === "lifetime"
                ? t("lifetime")
                : p.product === "reset"
                  ? t("quotaReset")
                  : p.addon
                    ? t("pack")
                    : p.months,
              dataSize(p.quota),
              p.devices,
              p.group_name + " · L" + (p.level ?? 0),
              <Badge label={p.active ? "onSale" : "offSale"} />,
              can("ops") && (
                <div className="actions">
                  <Button variant="outline" onClick={() => addPlan(p)}>
                    {t("edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      ask({
                        action: "publish",
                        title: p.active ? "unpublish" : "publish",
                        hint: p.name,
                        data: { id: p.id, enabled: !p.active },
                      })
                    }
                  >
                    {t(p.active ? "unpublish" : "publish")}
                  </Button>
                </div>
              ),
            ])}
          />
        </Panel>
      );
    case "orders":
      return <Orders {...props} />;
    case "tickets":
      return (
        <>
          <Tickets {...props} />
          <Panel
            title="help"
            tools={
              <Button
                onClick={() =>
                  ask({
                    title: "article",
                    action: "article",
                    fields: [
                      ["name", "cn"],
                      ["en", "en"],
                      ["text", "guideText", "", "textarea"],
                      ["guideEn", "guideEn", "", "textarea"],
                    ],
                  })
                }
              >
                {t("article")}
              </Button>
            }
          >
            {s.articles?.map((a) => (
              <div key={a.id} className="line">
                <span>
                  {a.name} · {a.en}
                </span>
                <Button
                  variant="outline"
                  onClick={() =>
                    ask({
                      title: a.active ? "unpublish" : "publish",
                      action: "articleState",
                      data: { id: a.id, enabled: !a.active },
                      hint: a.name,
                    })
                  }
                >
                  {t(a.active ? "unpublish" : "publish")}
                </Button>
              </div>
            ))}
          </Panel>
        </>
      );
    case "financePage":
      return (
        <>
          <Stats
            items={
              s.revenue!.length
                ? s.revenue!.map((x) => [
                    t("total") + " · " + x.currency,
                    money(x.total, x.currency),
                  ])
                : [["total", "—"]]
            }
          />
          <Stats
            items={[
              [
                "walletSales",
                s.walletSales
                  ?.map((v) => money(v.total, v.currency))
                  .join(" / ") || "—",
              ],
            ]}
          />
          <p className="muted">{t("salesNote")}</p>
          <Panel title="daily">
            <Table
              heads={["time", "currency", "amount"]}
              rows={s.daily!.map((d) => [
                d.day,
                d.currency,
                money(d.total, d.currency),
              ])}
            />
          </Panel>
          <Panel title="transactions">
            <Table
              heads={["order", "trace", "amount", "status", "time"]}
              rows={s.payments!.map((o) => [
                fmtID(o.oid),
                o.reference,
                money(o.amount, o.currency),
                t(o.status === "review" ? "needsReview" : o.status),
                <>
                  {date(o.created)}
                  {!s.integration &&
                    o.status === "review" &&
                    can("finance") && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          ask({
                            title: "reverse",
                            action: "reverse",
                            fields: [reason, pass],
                            hint: o.reference,
                            data: { id: o.oid },
                          })
                        }
                      >
                        {t("reverse")}
                      </Button>
                    )}
                </>,
              ])}
            />
          </Panel>
          <Ledger s={s} />
        </>
      );
    case "nodes":
      return (
        <>
          <Panel
            title="health"
            tools={
              <div className="actions">
                <Button variant="outline" onClick={() => go("fleet")}>
                  {t("fleet")}
                </Button>
                {can("tech") &&
                  (!s.integration || !!unusedHosts(s)?.length) && (
                    <Button
                      onClick={() =>
                        ask({
                          action: "node",
                          title: "enroll",
                          hint: t("enrollHint"),
                          fields: [
                            [
                              "name",
                              "name",
                              unusedHosts(s)?.[0],
                              unusedHosts(s),
                            ],
                            ["group", "group", "default"],
                            pass,
                          ],
                        })
                      }
                    >
                      <Plus />
                      {t("enroll")}
                    </Button>
                  )}
              </div>
            }
          >
            {s.nodes!.map((n) => (
              <article className="node" key={n.id}>
                <div className="between">
                  <h3>
                    {n.name} · {n.group_name}
                  </h3>
                  <Badge label={health(n)} />
                </div>
                <div className="facts">
                  <div>
                    <small>{t("heartbeat")}</small>
                    {date(n.heartbeat)}
                  </div>
                  <div>
                    <small>
                      {t("probe")} · {date(n.checked)}
                    </small>
                    {t(
                      n.observed
                        ? n.reachable
                          ? "normal"
                          : "down"
                        : "unknown",
                    )}
                  </div>
                  <div>
                    <small>{t("sync")}</small>v{n.applied} / v{n.revision}
                  </div>
                  <div>
                    <small>{t("used")}</small>
                    {dataSize(n.mib)} · {t("backlog")} {n.pending + n.backlog}
                  </div>
                </div>
                {can("tech") && !n.revoked && (
                  <div className="actions">
                    {!s.integration && (
                      <Button
                        variant="outline"
                        disabled={!n.fresh || n.maintenance}
                        onClick={() =>
                          ask({
                            title: "sample",
                            action: "sample",
                            hint: n.name,
                            data: { id: n.id },
                            fields: [
                              [
                                "uid",
                                "UID",
                                s.services?.[0]?.uid ?? 1,
                                "number",
                              ],
                              ["amount", "MiB", 256, "number"],
                            ],
                          })
                        }
                      >
                        {t("sample")}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          title: "reconfigure",
                          action: "reconfigure",
                          data: { id: n.id },
                          fields: [["group", "group", n.group_name]],
                          hint:
                            n.name +
                            (n.shared_groups ? " · " + t("clearSharing") : ""),
                        })
                      }
                    >
                      {t("reconfigure")}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          action: "maintenance",
                          title: n.maintenance ? "resume" : "maintenance",
                          data: { id: n.id, enabled: !n.maintenance },
                          hint: n.name,
                        })
                      }
                    >
                      {t(n.maintenance ? "resume" : "maintenance")}
                    </Button>
                    {n.name !== "Local 01" && (
                      <Button
                        variant="danger"
                        onClick={() =>
                          ask({
                            action: "revoke",
                            title: "revoke",
                            fields: [pass],
                            data: { id: n.id },
                            hint: n.name + " · " + t("revokeWarning"),
                          })
                        }
                      >
                        {t("revoke")}
                      </Button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </Panel>
          <Panel title="trends">
            <Table
              heads={["ID", "time", "samples", "heartbeat", "probe"]}
              rows={s.trends!.map((v) => [
                v.node,
                v.day,
                v.samples,
                v.online + " / " + v.samples,
                v.observed ? v.reachable + " / " + v.observed : t("unknown"),
              ])}
            />
          </Panel>
          <Panel title="alerts">
            <Table
              heads={["ID", "time", "resolved"]}
              rows={s.alerts!.map((x) => [
                x.node,
                date(x.created),
                date(x.resolved),
              ])}
            />
          </Panel>
          <Panel title="devices">
            <Table
              heads={["UID", "plan", "group", "used", "expires"]}
              rows={
                s.services?.map((v) => [
                  v.uid,
                  bilingual(v.name, v.en),
                  v.group_name + " · L" + (v.level ?? 0),
                  dataSize(v.billed ?? v.used),
                  date(v.ends),
                ]) ?? []
              }
            />
          </Panel>
        </>
      );
    case "marketing":
      return (
        <>
          <Panel
            title="coupon"
            tools={
              can("ops") && (
                <Button
                  onClick={() =>
                    ask({
                      title: "create",
                      action: "coupon",
                      fields: [
                        ["code", "coupon"],
                        ["amount", "discount", 10, "number"],
                        ["remaining", "count", 100, "number"],
                        ["days", "days", 30, "number"],
                        ["enabled", "renewalOnly", false, "checkbox"],
                      ],
                    })
                  }
                >
                  {t("create")}
                </Button>
              )
            }
          >
            <Table
              heads={[
                "coupon",
                "discount",
                "count",
                "expires",
                "status",
                "action",
              ]}
              rows={s.coupons!.map((c) => [
                c.code + (c.renewal ? " · " + t("renewalOnly") : ""),
                c.discount,
                c.remaining,
                date(c.expires),
                <Badge label={c.active ? "active" : "paused"} />,
                can("ops") && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      ask({
                        action: "toggleCoupon",
                        title: "toggleCoupon",
                        data: { code: c.code, enabled: !c.active },
                        hint: c.code,
                      })
                    }
                  >
                    {t("toggle")}
                  </Button>
                ),
              ])}
            />
          </Panel>
          <Panel title="campaign">
            <p>{t("marketingOpt")}</p>
            {can("ops") && (
              <Button
                onClick={() =>
                  ask({
                    title: "campaign",
                    action: "campaign",
                    fields: [
                      ["text", "noticeText", "", "textarea"],
                      ["en", "noticeEn", "", "textarea"],
                    ],
                    after: (result) =>
                      ask({
                        title: "done",
                        action: "",
                        hint: t("count") + " · " + result.count,
                      }),
                  })
                }
              >
                {t("campaign")}
              </Button>
            )}
          </Panel>
        </>
      );
    case "site":
      return (
        <>
          <Panel
            title="brand"
            tools={
              <Button
                onClick={() =>
                  ask({
                    title: "site",
                    action: "settings",
                    fields: [
                      ["name", "siteName", brand.name],
                      ["color", "color", brand.color, "color"],
                      ["zone", "zone", brand.timezone],
                      ["contact", "contactName", brand.contact, "email"],
                      ["notice", "noticeText", brand.notice, "textarea"],
                      ["noticeEn", "noticeEn", brand.notice_en, "textarea"],
                      ["guide", "guideText", brand.guide, "textarea"],
                      ["guideEn", "guideEn", brand.guide_en, "textarea"],
                      ["link", "link", brand.link, "url"],
                      ["policy", "policy", brand.policy, "textarea"],
                      ["policyEn", "policyEn", brand.policy_en, "textarea"],
                    ],
                  })
                }
              >
                {t("edit")}
              </Button>
            }
          >
            <h3>{brand.name}</h3>
            <p>
              {brand.contact} · {brand.timezone} · {brand.color}
            </p>
            <p>{brand.notice}</p>
            <p>{brand.notice_en}</p>
          </Panel>
          <Panel title="management">
            {sets.map(([k, v]) => (
              <div className="line" key={k}>
                <b>
                  {t(s.integration && k === "payments" ? "walletPayments" : k)}
                </b>
                <Badge label={v ? "active" : "paused"} />
                <Button
                  variant="outline"
                  onClick={() =>
                    ask({
                      title:
                        s.integration && k === "payments"
                          ? "walletPayments"
                          : k,
                      action: k,
                      hint: t(v ? "suspend" : "resume"),
                      data: { enabled: !v },
                      fields: [pass],
                    })
                  }
                >
                  {t(v ? "suspend" : "resume")}
                </Button>
              </div>
            ))}
          </Panel>
        </>
      );
    case "team":
      return (
        <Panel
          title="team"
          tools={
            <Button
              onClick={() =>
                ask({
                  title: "member",
                  action: "staff",
                  hint: t("staffHint"),
                  fields: [
                    ["email", "email", "", "email"],
                    [
                      "role",
                      "role",
                      "ops",
                      ["ops", "finance", "support", "tech", "audit"],
                    ],
                    ["secret", "staffPass", "", "password"],
                    pass,
                  ],
                })
              }
            >
              {t("member")}
            </Button>
          }
        >
          <Table
            heads={["email", "role", "status", "action"]}
            rows={s.staff!.map((v) => [
              v.email,
              t(v.role),
              t(v.suspended ? "paused" : "active"),
              v.role !== "owner" && (
                <Button
                  variant="outline"
                  onClick={() =>
                    ask({
                      title: "disableStaff",
                      action: "disableStaff",
                      hint: v.email,
                      data: { id: v.id, enabled: !v.suspended },
                      fields: [pass],
                    })
                  }
                >
                  {t(v.suspended ? "resume" : "suspend")}
                </Button>
              ),
            ])}
          />
        </Panel>
      );
    case "activity":
      return (
        <Panel title="activity">
          <Table
            heads={["time", "actor", "action", "target", "result", "trace"]}
            rows={s.audit!.map((v) => [
              date(v.created),
              v.actor,
              t(v.action),
              v.target,
              v.result === "ok" ? t("done") : t(v.result),
              v.trace,
            ])}
          />
        </Panel>
      );
    case "system":
      return (
        <>
          <Panel
            title={s.integration ? "integration" : "license"}
            tools={
              !s.integration && (
                <Button
                  variant="outline"
                  onClick={() =>
                    ask({
                      title: "license",
                      action: "license",
                      fields: [
                        [
                          "kind",
                          "status",
                          sys!.license,
                          ["sandbox", "offline", "expired", "invalid"],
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
            <h3>X-Panel {s.integration ? "0.4.0" : "0.3.0"}</h3>
            <p>{t(s.integration ? "networkSupport" : "localSupport")}</p>
            {!s.integration && (
              <Badge
                label={
                  sys!.license === "invalid"
                    ? "invalidLicense"
                    : sys!.license === "offline"
                      ? "unreachable"
                      : sys!.license
                }
              />
            )}
          </Panel>
          {s.grant && (
            <Panel
              title="verifyGrant"
              tools={
                <Button
                  onClick={() =>
                    ask({
                      title: "verifyGrant",
                      action: "verifyGrant",
                      hint: t("grantHint"),
                      fields: [["token", "grantCode", "", "textarea"], pass],
                    })
                  }
                >
                  {t("verifyGrant")}
                </Button>
              }
            >
              <p>ID · {s.grant.instance}</p>
              <Badge
                label={
                  s.grant.status === "invalid"
                    ? "invalidLicense"
                    : s.grant.status
                }
              />
              {s.grant.expires > 0 && (
                <p>{date(new Date(s.grant.expires * 1000).toISOString())}</p>
              )}
            </Panel>
          )}
          {s.backup && (
            <Panel
              title="backupNow"
              tools={
                <Button
                  disabled={s.backup.state === "processing"}
                  onClick={() =>
                    ask({
                      title: "backupNow",
                      action: "backupNow",
                      fields: [pass],
                      hint: t("guideBackup"),
                    })
                  }
                >
                  {t("backupNow")}
                </Button>
              }
            >
              <Badge
                label={
                  s.backup.state === "processing"
                    ? "backupWait"
                    : s.backup.state
                }
              />
              {s.backup.at && !s.backup.at.startsWith("0001") && (
                <p>{date(s.backup.at)}</p>
              )}
            </Panel>
          )}
          <Panel title="database">
            <h3>PostgreSQL {sys!.dbversion}</h3>
            <p>{(sys!.bytes / 1048576).toFixed(1)} MiB</p>
            <p>{t("guideBackup")}</p>
            <Button
              variant="outline"
              onClick={() =>
                download("diagnostics", {
                  time: s.time,
                  version: "0.3.0",
                  system: s.system,
                  tasks: s.tasks?.map(({ name, status, runs, failures }) => ({
                    name,
                    status,
                    runs,
                    failures,
                  })),
                  nodes: s.nodes!.map((n) => ({
                    fresh: n.fresh,
                    applied: n.applied,
                    observed: n.observed,
                    pending: n.pending,
                  })),
                })
              }
            >
              {t("diagnostics")}
            </Button>
          </Panel>
        </>
      );
    default: {
      const pending =
        s.orders?.filter((o) => o.status === "processing").length ?? 0;
      const monitored =
        s.nodes?.filter((n) => n.enrolled && !n.revoked && !n.maintenance) ??
        [];
      const healthy = monitored.filter((n) => health(n) === "normal").length;
      const items: [string, number][] = [
        ["nodes", monitored.length - healthy],
        [
          "fleet",
          (s.nodes ?? []).filter((n) => n.pending + n.backlog > 0).length,
        ],
        ["orders", pending],
        [
          "financePage",
          s.payments?.filter((x) => x.status === "review").length ?? 0,
        ],
        ["tickets", s.tickets?.filter((x) => x.status === "open").length ?? 0],
      ];
      const stats: [string, string | number][] = [];
      if (s.accounts) stats.push(["customers", s.customers!]);
      if (s.revenue)
        stats.push([
          "total",
          s.revenue.map((v) => money(v.total, v.currency)).join(" / ") || "—",
        ]);
      if (s.nodes) stats.push(["health", healthy + " / " + monitored.length]);
      if (s.tickets) stats.push(["tickets", s.tickets.length]);
      const checks: [string, boolean][] = [
        ["account", s.me![0].mfa],
        ["site", brand.payments],
        ["branding", !!brand.branding.icon],
        ["tasks", !!s.outbox?.some((x) => x.status === "deliveredLocal")],
        ["nodes", healthy > 0],
        ["plans", s.plans.some((p) => p.active)],
        ["orders", !!s.orders?.some((o) => o.status === "paid")],
        ["system", s.backup?.state === "done"],
      ];
      return (
        <>
          {sys && (
            <section className="launch">
              <div>
                <small>{t("checklist")}</small>
                <h2>{brand.name}</h2>
                <p>{t("launchHint")}</p>
              </div>
              <div className="completion">
                <strong>
                  {checks.filter((c) => c[1]).length} / {checks.length}
                </strong>
                <progress
                  value={checks.filter((c) => c[1]).length}
                  max={checks.length}
                />
              </div>
            </section>
          )}
          <Stats items={stats} />
          <div className="cols">
            <div>
              <Panel title="todo">
                {items
                  .filter(([, n]) => n > 0)
                  .map(([k, n]) => (
                    <button className="line" key={k} onClick={() => go(k)}>
                      {t(k)}
                      <b>{n}</b>
                      <ArrowRight />
                    </button>
                  ))}
                {items.every(([, n]) => !n) && (
                  <p className="calm">
                    <Check />
                    {t("normal")}
                  </p>
                )}
              </Panel>
              {s.daily && (
                <Panel title="dailyReport">
                  <Table
                    heads={["time", "amount"]}
                    rows={s.daily
                      .slice(0, 5)
                      .map((x) => [x.day, money(x.total, x.currency)])}
                  />
                </Panel>
              )}
            </div>
            {sys && (
              <Panel title="checklist">
                {checks.map(([k, v]) => (
                  <button key={k} className="line" onClick={() => go(k)}>
                    <b>{t(k)}</b>
                    <Badge label={v ? "done" : "notReady"} />
                  </button>
                ))}
              </Panel>
            )}
          </div>
          {s.orders && <Orders {...props} brief />}
        </>
      );
    }
  }
}
mount(Admin, nav);
