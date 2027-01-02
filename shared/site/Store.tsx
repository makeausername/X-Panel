import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowDownToLine,
  MonitorSmartphone,
  ChartNoAxesCombined,
  MessagesSquare,
  Globe,
  Menu,
  X,
  CheckCircle2,
  ChevronDown,
  BookOpen,
  Ticket,
  Mail,
  Send,
  MousePointer2,
} from "lucide-react";
import { Visual, Atlas } from "./Visual";
import { arranged, platform, type Pair, type SiteModel } from "./model";
import zh from "./zh-CN.json";
import english from "./en-US.json";

type Props = {
  model: SiteModel;
  en: boolean;
  path: string;
  preview?: (section: string) => void;
};
const routes: Record<string, string> = {
  "/pricing": "plans",
  "/docs": "guide",
  "/download": "downloads",
  "/status": "status",
  "/terms": "terms",
};
const accents = {
  aurora: "#9adfff",
  minimal: "#125b53",
  enterprise: "#1452c7",
};
export function Store({ model: m, en, path, preview }: Props) {
  const d = m.design,
    base = m.base[0],
    name = d.name || base.name,
    lang = en ? "en-US" : "zh-CN";
  const t = en ? english : zh;
  const pick = (a: string, b: string) => (en ? b || a : a || b);
  const text = (pair?: Pair) => (pair ? pick(pair.zh, pair.en) : "");
  const copy = (key: string) => text(d.copy[key]);
  const url = (p: string) => p + "?lang=" + lang;
  const visible = (id: string) =>
    !d.hidden.includes(id) &&
    (!m.integration ||
      preview ||
      routes[path] === id ||
      ((id !== "coverage" || !!m.regions?.length) &&
        (id !== "downloads" || !!m.clients?.length)));
  const [menu, open] = useState(false),
    [os, change] = useState(platform),
    [query, search] = useState("");
  const target = routes[path];
  const nav = [
    ["/pricing", t.plans],
    ["/download", t.downloads],
    ["/docs", t.guide],
    ["/status", t.status],
  ].filter(([p]) => visible(routes[p]));
  const glyph = base.icon || "";
  const logo = (
    <a className="logo" href={url("/")}>
      {preview && d.logo ? (
        <img src={d.logo} alt="" />
      ) : glyph && !d.logo ? (
        <span>{glyph}</span>
      ) : (
        <img src={preview ? "/site-icon" : d.logo || "/site-icon"} alt="" />
      )}
      {name}
    </a>
  );
  const destination = d.target || "/pricing";
  const targetAvailable =
    (!routes[destination] || visible(routes[destination])) &&
    (destination !== "/register" || base.registration);
  const accent = d.color || accents[d.theme];
  const luma = [1, 3, 5]
    .map((i) => parseInt(accent.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const onAccent =
    luma[0] * 0.2126 + luma[1] * 0.7152 + luma[2] * 0.0722 > 0.18
      ? "#050d1e"
      : "#fff";
  const actions = (
    <div className="ctas">
      <a
        className="primary"
        href={url(targetAvailable ? destination : "/dashboard")}
      >
        {targetAvailable ? copy("cta") : t.portal} <ArrowRight size={19} />
      </a>
      {visible("downloads") && (
        <a href={url("/download")}>
          <ArrowDownToLine size={18} />
          {t.downloads}
        </a>
      )}
    </div>
  );
  const clients = m.clients?.filter((x) => x.platform === os) ?? [];
  const articles =
    m.articles?.filter((x) =>
      (x.name + x.en + x.body + x.body_en)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ) ?? [];
  const products = arranged(d, m.plans);
  const status =
    (m.health?.[0]?.state as "normal" | "degraded" | "unknown") || "unknown";
  function section(id: string) {
    const title =
      target === id ? (
        <h1 className="subTitle">{copy(id)}</h1>
      ) : (
        <h2>{copy(id)}</h2>
      );
    const extra = d.custom[Number(id.slice(5))];
    switch (id) {
      case "hero":
        return (
          <div className="intro">
            <div className="art">
              {d.cover ? (
                <img src={d.cover} alt="" />
              ) : (
                <Visual theme={d.theme} />
              )}
            </div>
            <div className="introText">
              <h1>{copy("headline")}</h1>
              <p>{copy("intro")}</p>
              {actions}
            </div>
          </div>
        );
      case "notice":
        return base.notice || base.notice_en ? (
          <aside>
            <b>{copy(id)}</b>
            <p>{pick(base.notice, base.notice_en)}</p>
          </aside>
        ) : null;
      case "benefits":
        return (
          <>
            {title}
            <div className="features">
              {d.features.map((x, i) => {
                const Icon = [
                  MonitorSmartphone,
                  ChartNoAxesCombined,
                  MessagesSquare,
                ][i % 3];
                return (
                  <article key={i}>
                    <Icon size={32} strokeWidth={1.55} />
                    <h3>{text(x.title)}</h3>
                    <p>{text(x.text)}</p>
                  </article>
                );
              })}
            </div>
          </>
        );
      case "coverage":
        return (
          <div className="regions">
            <div>
              {title}
              {m.regions?.length ? (
                <div className="chips">
                  {m.regions.map(({ region }) => (
                    <span key={region}>{region}</span>
                  ))}
                </div>
              ) : (
                <p>{t.noRegion}</p>
              )}
            </div>
            {d.map && <Atlas />}
          </div>
        );
      case "plans":
        return (
          <>
            {title}
            <p>{products.length ? t.subject : t.empty}</p>
            <div className="products">
              {products.map((p) => (
                <article
                  key={p.id}
                  className={d.featured === p.id ? "featured" : ""}
                >
                  <div className="row">
                    <small>{pick(p.category, p.category_en)}</small>
                    {p.id === d.featured && <b>{copy("recommend")}</b>}
                  </div>
                  <h3>{pick(p.name, p.en)}</h3>
                  <div className="price">
                    {p.trial
                      ? t.trial
                      : new Intl.NumberFormat(lang, {
                          style: "currency",
                          currency: p.currency,
                        }).format(p.price / 100)}
                    <small>
                      {" "}
                      /{" "}
                      {p.product === "lifetime"
                        ? t.lifetime
                        : p.months +
                          " " +
                          (p.months === 1 ? t.oneMonth : t.month)}
                    </small>
                  </div>
                  <dl>
                    {p.grid &&
                      p.grid !== "-" &&
                      !p.trial &&
                      p.grid.split(",").map((pair) => {
                        const [period, cost] = pair.split("=").map(Number);
                        return (
                          <div key={period} className="row">
                            <dt>
                              {period} {period === 1 ? t.oneMonth : t.month}
                            </dt>
                            <dd>
                              {new Intl.NumberFormat(lang, {
                                style: "currency",
                                currency: p.currency,
                              }).format(cost / 100)}
                            </dd>
                          </div>
                        );
                      })}
                    {[
                      [
                        p.reset_day === -1 ? t.wholeTerm : t.monthly,
                        p.quota >= 1024
                          ? +(p.quota / 1024).toFixed(2) + " GiB"
                          : p.quota + " MiB",
                      ],
                      [t.speed, p.speed + " Mbps"],
                      [t.devices, p.devices],
                      ...(p.per_user ? [[t.limit, p.per_user]] : []),
                    ].map(([k, v]) => (
                      <div key={k} className="row">
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {p.sold || !base.payments ? (
                    <button disabled>{p.sold ? t.sold : t.paused}</button>
                  ) : (
                    <a
                      className="primary"
                      data-plan={p.id}
                      href={
                        url(base.registration ? "/register" : "/login") +
                        "&plan=" +
                        p.id +
                        "&rev=" +
                        p.revision
                      }
                    >
                      {t.choose}
                      <ArrowRight size={18} />
                    </a>
                  )}
                </article>
              ))}
            </div>
            {!products.length && (
              <a className="more" href={url("/login")}>
                {t.login} <ArrowUpRight />
              </a>
            )}
          </>
        );
      case "guide":
        return (
          <>
            {title}
            <ol>
              {[t.step1, t.step2, t.step3].map((x, i) => (
                <li key={x}>
                  <strong>{i + 1}</strong>
                  {x}
                </li>
              ))}
            </ol>
            {target ? (
              <>
                <input
                  type="search"
                  aria-label={t.help}
                  placeholder={t.help}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {!articles.length && (
                  <p>{query.trim() ? t.nothing : t.emptyHelp}</p>
                )}
                {articles.map((x) => (
                  <details key={x.id}>
                    <summary>
                      {pick(x.name, x.en)}
                      <ChevronDown />
                    </summary>
                    <p>{pick(x.body, x.body_en)}</p>
                  </details>
                ))}
              </>
            ) : (
              <a className="more" href={url("/docs")}>
                <BookOpen />
                {t.guide}
              </a>
            )}
          </>
        );
      case "downloads":
        return (
          <>
            {title}
            <div className="chips" role="group" aria-label={t.platform}>
              {["Windows", "macOS", "iOS", "Android", "Linux"].map((x) => (
                <button
                  key={x}
                  aria-pressed={x === os}
                  onClick={() => change(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            {clients.map((x) => (
              <article className="release" key={x.id}>
                <div className="row">
                  <h3>
                    {pick(x.name, x.en)} · {x.version}
                  </h3>
                  <a
                    className="primary"
                    href={x.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t.download}
                    <ArrowDownToLine size={18} />
                  </a>
                </div>
                <p>{pick(x.body, x.body_en)}</p>
                <small>SHA-256 · {x.checksum}</small>
              </article>
            ))}
            {!clients.length && <p>{t.clientEmpty}</p>}
          </>
        );
      case "status":
        return (
          <div className="service">
            <div>
              {title}
              <p>{m.integration ? t.edgeProbe : t.probe}</p>
            </div>
            <strong className={status}>
              <i />
              {t[status]}
            </strong>
          </div>
        );
      case "faq":
        return (
          <>
            {title}
            {d.questions.map((x, i) => (
              <details key={i}>
                <summary>
                  {text(x.title)}
                  <ChevronDown />
                </summary>
                <p>{text(x.text)}</p>
              </details>
            ))}
          </>
        );
      case "terms":
        return (
          <>
            {target === id ? (
              <h1 className="subTitle">{t.terms}</h1>
            ) : (
              <h2>{t.terms}</h2>
            )}
            <p>
              {copy("terms") || pick(base.policy, base.policy_en) || t.noTerms}
            </p>
            {copy("privacy") && (
              <>
                <h3>{t.privacy}</h3>
                <p>{copy("privacy")}</p>
              </>
            )}
          </>
        );
      default:
        return extra ? (
          <>
            <h2>{text(extra.title)}</h2>
            <p>{text(extra.text)}</p>
          </>
        ) : null;
    }
  }
  const parts = target
    ? visible(target)
      ? target === "guide"
        ? ["notice", "guide", "faq"]
        : [target]
      : []
    : d.layout;
  const wrap = (id: string, content: ReactNode) =>
    content ? (
      <section
        className={"part " + id}
        data-section={id}
        key={id}
        onClick={() => preview?.(id)}
      >
        <div className="inside">{content}</div>
      </section>
    ) : null;
  return (
    <div
      className={
        "website " +
        d.theme +
        (target ? " inner" : "") +
        (d.cover ? " hasCover" : "")
      }
      style={{ "--ink": accent, "--onAccent": onAccent } as CSSProperties}
      onClickCapture={
        preview
          ? (e) => {
              if ((e.target as Element).closest("a")) e.preventDefault();
            }
          : undefined
      }
    >
      <a className="skip" href="#content">
        {t.skip}
      </a>
      <header>
        <div className="bar">
          {logo}
          <nav className={menu ? "menuOpen" : ""}>
            {nav.map(([p, label]) => (
              <a
                key={p}
                aria-current={p === path ? "page" : undefined}
                href={url(p)}
              >
                {label}
              </a>
            ))}
            {base.registration && (
              <a className="phoneSignup" href={url("/register")}>
                {t.register}
              </a>
            )}
          </nav>
          <div className="links">
            <a
              href={path + "?lang=" + (en ? "zh-CN" : "en-US")}
              onClick={() => {
                if (!preview)
                  document.cookie =
                    "xp_locale=" +
                    (en ? "zh-CN" : "en-US") +
                    "; Path=/; SameSite=Lax; Max-Age=31536000";
              }}
            >
              <Globe size={16} />
              {en ? "中文" : "EN"}
            </a>
            <a href={url("/login")}>{t.login}</a>
            {base.registration && (
              <a className="join" href={url("/register")}>
                {t.register}
                <ArrowUpRight size={15} />
              </a>
            )}
            <button
              aria-expanded={menu}
              className="hamb"
              aria-label={t.menu}
              onClick={() => open(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main id="content">
        {!parts.length && wrap("closed", <p>{t.hidden}</p>)}
        {parts.filter(visible).map((id) => wrap(id, section(id)))}
      </main>
      <footer>
        <div className="inside">
          <div className="row">
            {logo}
            <a href={url("/dashboard")}>
              <MousePointer2 />
              {t.portal}
            </a>
          </div>
          <div className="contacts">
            {(!m.integration ||
              copy("terms") ||
              copy("privacy") ||
              pick(base.policy, base.policy_en)) && (
              <a href={url("/terms")}>{t.terms}</a>
            )}
            <a href={url("/dashboard") + "#supportPage"}>
              <Ticket />
              {t.contact}
            </a>
            {d.email && (
              <a href={"mailto:" + d.email}>
                <Mail />
                {d.email}
              </a>
            )}
            {d.telegram && (
              <a href={"https://t.me/" + d.telegram} rel="noreferrer">
                <Send />
                Telegram
              </a>
            )}
            {d.chat && (
              <a href={d.chat} rel="noreferrer">
                <MessagesSquare />
                {t.chat}
              </a>
            )}
          </div>
          <div className="row">
            <small>
              © {new Date().getFullYear()} {copy("footer") || name}
            </small>
            <small>
              <CheckCircle2 size={14} />{" "}
              {m.integration ? t.integration : t.local}
            </small>
          </div>
        </div>
      </footer>
    </div>
  );
}
