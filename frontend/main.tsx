import {
  Connect,
  NodeList,
  Clients,
  Subscriptions,
  WalletPage,
} from "./services";
import { Incidents, IdentityTools, Refunds } from "../shared/operations";
import { CloudDownload, QrCode, WalletCards, ShieldAlert } from "lucide-react";
import { useState } from "react";
import {
  House,
  Store,
  MonitorSmartphone,
  ReceiptText,
  LifeBuoy,
  Bell,
  Gift,
  Shield,
  ArrowRight,
  BookOpen,
  Check,
  Download,
} from "lucide-react";
import { mount, Globe } from "../shared/app";
import {
  Button,
  call,
  Badge,
  Table,
  Panel,
  Stats,
  pass,
  t,
  date,
  money,
  dataSize,
  bilingual,
  eventText,
  Secret,
  fmtID,
  lang,
} from "../shared/ui";
import { Account, Tickets, Orders, Ledger } from "../shared/pages";
import type { PageProps, Plan, Service } from "../shared/model";

function resetDate(a: Service) {
  const begin = new Date(a.starts),
    dt = new Date(a.cycle_start);
  const d = a.effective?.reset_day ?? 0;
  if (d === -1) return a.ends;
  if (d > 0) {
    const now = +dt;
    dt.setUTCHours(0, 0, 0, 0);
    const advance = () =>
      dt.setUTCDate(
        Math.min(
          d,
          new Date(
            Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0),
          ).getUTCDate(),
        ),
      );
    if (advance() <= now) {
      dt.setUTCDate(1);
      dt.setUTCMonth(dt.getUTCMonth() + 1);
      advance();
    }
    return new Date(Math.min(+dt, +new Date(a.ends))).toISOString();
  }
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + 1);
  dt.setUTCDate(
    Math.min(
      a.anchor_day ?? begin.getUTCDate(),
      new Date(
        Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0),
      ).getUTCDate(),
    ),
  );
  return new Date(Math.min(+dt, +new Date(a.ends))).toISOString();
}
function Portal(props: PageProps) {
  const { s, page, go, ask } = props,
    me = s.me![0],
    brand = s.settings[0],
    a = s.services?.[0],
    plan = s.plans.find((p) => p.id === a?.plan);
  const link = s.invitation?.[0];
  const [term, find] = useState("");
  const [platform, choose] = useState("Windows");
  const note = bilingual(brand.notice, brand.notice_en),
    guide = bilingual(brand.guide, brand.guide_en);
  const state = me.suspended
    ? "paused"
    : !a
      ? "noService"
      : (a.billed ?? a.used) >= a.quota
        ? "exhausted"
        : "active";
  const [priceError, warn] = useState("");
  const [pricing, requestPrice] = useState(false);
  const [durations, setDurations] = useState<Record<number, number>>({});
  const choices = (p: Plan) =>
    [
      [p.months, p.price],
      ...(p.grid && p.grid !== "-"
        ? p.grid.split(",").map((pair) => pair.split("=").map(Number))
        : []),
    ].sort((x, y) => x[0] - y[0]);
  const selected = (p: Plan) => {
    const [months, price] = choices(p).find(([m]) => m === durations[p.id]) ?? [
      p.months,
      p.price,
    ];
    return { ...p, months, price };
  };
  const orderPlan = async (p: Plan, next = false) => {
    const purpose = next ? "next" : "";
    warn("");
    let offer = "";
    if (a && !next && !p.addon && a.plan !== p.id) {
      requestPrice(true);
      try {
        const preview = await call("quote", {
          id: p.id,
          revision: p.revision,
          months: p.months,
        });
        offer =
          t("upgradeCredit") +
          " " +
          money(preview.credit ?? 0, p.currency) +
          " / " +
          t("dueNow") +
          " " +
          money(preview.amount ?? 0, p.currency) +
          "\n";
      } catch (e) {
        warn(e instanceof Error ? e.message : t("failed"));
        return;
      } finally {
        requestPrice(false);
      }
    }

    ask({
      title: next
        ? "scheduleChange"
        : p.product === "reset"
          ? "quotaReset"
          : p.addon
            ? "pack"
            : a
              ? a.plan === p.id
                ? "renew"
                : "upgrade"
              : "buy",
      action: "order",
      hint:
        offer +
        bilingual(p.name, p.en) +
        (p.addon
          ? ""
          : p.product === "lifetime"
            ? " · " + t("lifetime")
            : " · " + p.months + " " + t("month")) +
        " · " +
        (p.trial ? t("trial") : money(p.price, p.currency)) +
        "\n" +
        (next
          ? t("scheduleHint")
          : p.product === "reset"
            ? t("quotaResetHint")
            : p.addon
              ? t("packHint")
              : a && a.plan !== p.id
                ? t("upgradeHint")
                : t("quote")),
      fields: p.trial ? [] : [["coupon", "coupon"]],
      data: {
        id: p.id,
        revision: p.revision,
        months: p.months,
        purpose,
        key: crypto.randomUUID(),
      },
      after: () => go("orders"),
    });
  };
  const wallet = (
    <Stats
      items={
        s.wallet?.length
          ? s.wallet.map((x) => ["wallet", money(x.balance, x.currency)])
          : [["wallet", "—"]]
      }
    />
  );
  switch (page) {
    case "account":
      return (
        <>
          <Account {...props} />
          <IdentityTools {...props} />
        </>
      );
    case "subscriptions":
      return <Subscriptions {...props} />;
    case "walletPage":
      return (
        <>
          <WalletPage {...props} />
          <Ledger s={s} />
        </>
      );
    case "reviews":
      return <Incidents {...props} />;
    case "shop":
      return (
        <>
          <p>{t("quote")}</p>
          <div className="plans">
            {s.plans.map((p) => (
              <section className="plan" key={p.id}>
                {p.category && (
                  <small>{bilingual(p.category, p.category_en)}</small>
                )}
                <h2>{bilingual(p.name, p.en)}</h2>
                {choices(p).length > 1 && (
                  <label>
                    {t("billingTerm")}
                    <select
                      value={selected(p).months}
                      onChange={(e) =>
                        setDurations({
                          ...durations,
                          [p.id]: Number(e.target.value),
                        })
                      }
                    >
                      {choices(p).map(([m, c]) => (
                        <option key={m} value={m}>
                          {m} {t("month")} · {money(c, p.currency)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <strong>
                  {p.trial ? t("trial") : money(selected(p).price, p.currency)}
                </strong>
                <small>
                  {p.product === "lifetime"
                    ? t("lifetime")
                    : p.product === "reset"
                      ? t("quotaReset")
                      : p.addon
                        ? t("pack")
                        : selected(p).months + " " + t("month")}
                  {!p.addon && p.product !== "lifetime" && !!p.reset_day && (
                    <small>
                      {" "}
                      /{" "}
                      {p.reset_day === -1
                        ? t("wholeTerm")
                        : t("resetUTC") + " " + p.reset_day}
                    </small>
                  )}
                </small>
                {(p.product === "reset"
                  ? [t("quotaResetHint")]
                  : p.addon
                    ? [dataSize(p.quota), t("packHint")]
                    : [
                        dataSize(p.quota) +
                          " / " +
                          t(p.reset_day === -1 ? "wholeTerm" : "monthlyUnit"),
                        p.speed + " Mbps",
                        t("devicesN") + " · " + p.devices,
                      ]
                ).map((v) => (
                  <p key={v}>
                    <Check />
                    {v}
                  </p>
                ))}
                {!!p.ip_cap && (
                  <p>
                    {t("maxSources")} · {p.ip_cap}
                  </p>
                )}
                {!!p.connection_cap && (
                  <p>
                    {t("activeStreams")} · {p.connection_cap}
                  </p>
                )}
                {p.bind_hwid && <p>{t("hardwareLock")}</p>}
                {p.shared_speed && <p>{t("sharedSpeed")}</p>}
                <Button
                  disabled={
                    pricing ||
                    me.suspended ||
                    !brand.payments ||
                    (p.addon && !a) ||
                    (!p.addon && a?.effective?.product === "lifetime")
                  }
                  onClick={() => orderPlan(selected(p))}
                >
                  {t(
                    p.product === "reset"
                      ? "quotaReset"
                      : p.addon
                        ? "pack"
                        : a
                          ? a.plan === p.id
                            ? "renew"
                            : "upgrade"
                          : "buy",
                  )}
                  <ArrowRight />
                </Button>
                {a &&
                  !p.addon &&
                  !p.trial &&
                  a.effective?.product !== "lifetime" &&
                  a.plan !== p.id && (
                    <Button
                      variant="outline"
                      disabled={pricing || me.suspended || !brand.payments}
                      onClick={() => orderPlan(selected(p), true)}
                    >
                      {t("scheduleChange")}
                    </Button>
                  )}
              </section>
            ))}
          </div>
          {priceError && <p role="alert">{priceError}</p>}
          {!s.plans.length && <p className="empty">{t("empty")}</p>}
          {!brand.payments && <p role="alert">{t("channel")}</p>}
        </>
      );
    case "orders":
      return (
        <>
          {wallet}
          <Orders {...props} />
          <Refunds {...props} />
          <Ledger s={s} />
        </>
      );
    case "devices":
      return (
        <Panel
          title="devices"
          tools={
            <Button
              onClick={() =>
                ask({
                  action: "device",
                  title: "device",
                  fields: [["name", "device"]],
                })
              }
            >
              {t("create")}
            </Button>
          }
        >
          <Table
            heads={["device", "created", "lastSubscriptionRead", "action"]}
            rows={s.devices!.map((d) => [
              <>
                {d.label}
                {d.sub_primary && <small>{t("primaryProfile")}</small>}
              </>,
              date(d.created),
              <>
                {d.sub_last ? date(d.sub_last) : "—"} {d.client_family}{" "}
                {d.bound && t("boundDevice")}
                {d.sub_limited && (
                  <small>
                    {t("subLimited")} {date(d.sub_limited)}
                  </small>
                )}
              </>,
              <Button
                variant="danger"
                onClick={() =>
                  ask({
                    action: "remove",
                    title: "remove",
                    hint: d.label + " · " + t("removeLinkHint"),
                    fields: d.subscribed ? [pass] : [],
                    data: { id: d.id },
                  })
                }
              >
                {t("remove")}
              </Button>,
            ])}
          />
          <p>{t("resetAllHelp")}</p>
          <Button
            variant="danger"
            onClick={() =>
              ask({
                title: "resetAllLinks",
                action: "resetSubscription",
                fields: [pass],
                hint: t("resetAllHelp"),
              })
            }
          >
            {t("resetAllLinks")}
          </Button>
          <details className="advanced">
            <summary>{t("legacyAccess")}</summary>
            <p>{t(s.integration ? "profileWarning" : "credHint")}</p>
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  title: "credential",
                  action: "credential",
                  fields: [pass],
                  hint: t(s.integration ? "profileWarning" : "credHint"),
                })
              }
            >
              {t("credential")}
            </Button>
          </details>
        </Panel>
      );
    case "guide":
      return (
        <>
          <Clients {...props} />{" "}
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
          <Panel title="step1">
            <div className="actions">
              {["Windows", "macOS", "Android", "iOS", "Linux"].map((p) => (
                <Button
                  key={p}
                  variant={p === platform ? "primary" : "outline"}
                  onClick={() => choose(p)}
                >
                  {p}
                </Button>
              ))}
            </div>
          </Panel>
          <Panel title="step2">
            <h3>{platform}</h3>
            <p>{guide}</p>
            {brand.link ? (
              <Button asChild>
                <a href={brand.link} target="_blank" rel="noreferrer">
                  <Download />
                  {t("download")}
                </a>
              </Button>
            ) : (
              <p>{t(s.integration ? "testGuide" : "noLink")}</p>
            )}
          </Panel>
          <Panel title="step3">
            <div className="actions">
              <Badge label={state} />
              <Button onClick={() => go(a ? "subscriptions" : "shop")}>
                {t(a ? "connectNow" : "shop")}
              </Button>
              <Button variant="outline" onClick={() => go("supportPage")}>
                {t("supportPage")}
              </Button>
            </div>
          </Panel>
        </>
      );
    case "notice":
      return (
        <Panel
          title="notice"
          tools={
            <Button
              variant="outline"
              onClick={() => ask({ title: "markRead", action: "markRead" })}
            >
              {t("markRead")}
            </Button>
          }
        >
          {note && <p>{note}</p>}
          {s.events!.map((v) => (
            <div className="line" key={v.id}>
              <span>
                {v.id > me.read_until && <span className="unread" />}
                {eventText(v.kind, v.message)}
              </span>
              <small>{date(v.created)}</small>
            </div>
          ))}
        </Panel>
      );
    case "rewards":
      return (
        <>
          <Panel title="rewards">
            <p>
              {brand.reward_days > 0
                ? brand.reward_days + " " + t("dayBonusHint")
                : brand.reward +
                  "% · " +
                  t(brand.first_only ? "firstRewardHint" : "rewardInfo")}
            </p>
            {link && brand.registration && (
              <p>
                {brand.invite_limit > 0 && (
                  <span>
                    {t("codeUsage")} {link.used} / {brand.invite_limit}{" "}
                  </span>
                )}
                {link.until_date && (
                  <span>
                    {t("codeEnds")} {date(link.until_date)}
                  </span>
                )}
                {!link.active && <strong> {t("codeSpent")}</strong>}
              </p>
            )}
            {s.inviteCode && link?.active !== false && brand.registration && (
              <>
                <p>{t("referralLink")}</p>
                <Secret
                  value={
                    location.origin +
                    "/register?ref=" +
                    s.inviteCode +
                    "&lang=" +
                    lang()
                  }
                />
                <details className="advanced">
                  <summary>{t("inviteQR")}</summary>
                  <img
                    className="shareCode"
                    width="192"
                    height="192"
                    loading="lazy"
                    alt={t("inviteQR")}
                    src={
                      "/api/user/state?qr=invite&lang=" +
                      lang() +
                      "&v=" +
                      encodeURIComponent(s.inviteCode.slice(-8))
                    }
                  />
                  <p>{t("invite")}</p>
                  <Secret value={s.inviteCode} />
                </details>
              </>
            )}
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  action: "rotateInvite",
                  title: "rotateInvite",
                  hint: t("rotateHint"),
                  fields: [pass],
                })
              }
            >
              {t("rotateInvite")}
            </Button>
          </Panel>
          <Stats
            items={[
              ["conversions", s.conversions ?? 0],
              ["invited", s.invites],
              [
                "conversionRatio",
                s.invites
                  ? new Intl.NumberFormat(lang(), {
                      style: "percent",
                      maximumFractionDigits: 1,
                    }).format((s.conversions ?? 0) / s.invites)
                  : "—",
              ],
            ]}
          />
          {Boolean(s.referralDays?.length) && (
            <details className="advanced">
              <summary>{t("inviteTrend")}</summary>
              <Table
                heads={["time", "invited", "conversions"]}
                rows={s.referralDays!.map((x) => [
                  x.day,
                  x.joined,
                  x.converted,
                ])}
              />
            </details>
          )}
          <Panel title="netRewards">
            <p>
              {s.rewardTotals
                ?.map((x) => money(x.total, x.currency))
                .join(" · ") || "—"}
            </p>
            {s.dayCredits?.map((x) => (
              <p key={String(x.redeemed)}>
                {t(x.redeemed ? "redeemedDays" : "pendingDays")} · {x.total}
              </p>
            ))}
            {a && s.dayCredits?.some((x) => !x.redeemed && x.total > 0) && (
              <Button
                onClick={() =>
                  ask({
                    action: "claimDays",
                    title: "claimDays",
                    hint: t("claimDaysHint"),
                    fields: [pass],
                  })
                }
              >
                {t("claimDays")}
              </Button>
            )}
          </Panel>
          <Ledger
            s={{
              ...s,
              ledger: s.ledger!.filter((x) =>
                ["reward", "revoke"].includes(x.kind),
              ),
            }}
          />
        </>
      );
    case "supportPage":
      return (
        <>
          <Panel
            title="help"
            tools={
              <input
                placeholder={t("findHelp")}
                aria-label={t("findHelp")}
                value={term}
                onChange={(e) => find(e.target.value)}
              />
            }
          >
            {s.articles
              ?.filter((v) =>
                [v.name, v.en, v.body, v.body_en]
                  .join(" ")
                  .toLowerCase()
                  .includes(term.toLowerCase()),
              )
              .map((v) => (
                <details key={v.id} className="comment">
                  <summary>{bilingual(v.name, v.en)}</summary>
                  <p>{bilingual(v.body, v.body_en)}</p>
                </details>
              ))}
            <h3>{t("helpful")}</h3>
            <p>{t("checkService")}</p>
            {guide && <p>{guide}</p>}
            <small>
              {brand.contact && !brand.contact.endsWith(".invalid")
                ? t("contact") + " · " + brand.contact
                : t("ticketSupport")}
            </small>
          </Panel>
          <Button
            variant="outline"
            onClick={() =>
              ask({
                action: "ticket",
                title: "human",
                fields: [
                  ["name", "name", term],
                  ["text", "body", term, "textarea"],
                ],
              })
            }
          >
            {t("human")}
          </Button>
          <Tickets {...props} />
        </>
      );
    default:
      return (
        <>
          <section className="hero">
            <Globe />
            <small>{brand.name}</small>
            <h2>
              {a
                ? bilingual(a.name, a.en)
                : bilingual(
                    brand.branding.headline || "",
                    brand.branding.headline_en || "",
                  ) || t("welcome")}
            </h2>
            {a ? (
              <>
                <p>
                  {t(state)} · {t("expires")}{" "}
                  {a.effective?.product === "lifetime"
                    ? t("lifetime")
                    : date(a.paid_until)}
                </p>
                <h3>
                  {dataSize(Math.max(0, a.quota - (a.billed ?? a.used)))}{" "}
                  <small>
                    / {dataSize(a.quota)} · {t("remaining")}
                  </small>
                </h3>
                <progress
                  max={a.quota}
                  value={Math.max(0, a.quota - (a.billed ?? a.used))}
                />
              </>
            ) : (
              <p>{t(s.integration ? "networkStart" : "newService")}</p>
            )}
            <div className="actions">
              <Button
                onClick={() =>
                  a
                    ? document.getElementById("setupStart")?.focus()
                    : go("shop")
                }
              >
                {t(a ? "connectNow" : "shop")}
                <ArrowRight />
              </Button>
              {plan && !plan.trial && a?.effective?.product !== "lifetime" && (
                <Button
                  variant="ghost"
                  disabled={!brand.payments || me.suspended}
                  onClick={() =>
                    orderPlan(
                      choices(plan).some(([m]) => m === a?.effective?.months)
                        ? {
                            ...plan,
                            months: a!.effective!.months,
                            price: choices(plan).find(
                              ([m]) => m === a?.effective?.months,
                            )![1],
                          }
                        : plan,
                    )
                  }
                >
                  {t("renew")}
                </Button>
              )}
            </div>
          </section>
          {a && (
            <Stats
              items={[
                ["used", dataSize(a.billed ?? a.used)],
                ["devices", s.devices!.length + " / " + a.devices],
                [
                  "next",
                  a.effective?.product === "lifetime"
                    ? t("noReset")
                    : date(resetDate(a)),
                ],
              ]}
            />
          )}
          {a && (
            <div className="recordStack" id="setupStart" tabIndex={-1}>
              <Connect {...props} />
              <NodeList nodes={s.locations} />
            </div>
          )}
          {s.orders?.some(
            (o) => o.status === "pending" || o.status === "processing",
          ) && (
            <Button variant="outline" onClick={() => go("orders")}>
              {t("orders")} ·{" "}
              {t(
                s.orders.find((o) => o.status === "processing")
                  ? "processing"
                  : "pending",
              )}
              <ArrowRight />
            </Button>
          )}
          <div className="cols">
            <Panel title="history">
              <Table
                heads={["time", "used"]}
                rows={s.history!.map((x) => [x.day, dataSize(x.mib)])}
              />
            </Panel>
            <Panel title="periods">
              <Table
                heads={["order", "expires", "status"]}
                rows={s.periods!.map((x) => [
                  fmtID(x.oid),
                  date(x.ends),
                  t(
                    x.revoked
                      ? "revoked"
                      : x.oid === s.services?.[0]?.oid
                        ? "active"
                        : new Date(x.ends) < new Date()
                          ? "expired"
                          : "scheduled",
                  ),
                ])}
              />
            </Panel>
          </div>
          <Orders {...props} brief />
        </>
      );
  }
}
mount(Portal, () => [
  ["portal", House],
  ["shop", Store],
  ["orders", ReceiptText],
  ["subscriptions", CloudDownload],
  ["walletPage", WalletCards],
  ["reviews", ShieldAlert],
  ["guide", BookOpen],
  ["devices", MonitorSmartphone],
  ["notice", Bell],
  ["rewards", Gift],
  ["supportPage", LifeBuoy],
  ["account", Shield],
]);
