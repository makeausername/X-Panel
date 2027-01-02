import {
  useRef,
  useEffect,
  useState,
  type FormEvent,
  type ComponentType,
} from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import {
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  ChevronRight,
  Globe2,
  ShieldCheck,
  UserRound,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import type { Command, Field, PageProps, State } from "./model";
import {
  area,
  bilingual,
  Button,
  Fields,
  Secret,
  money,
  Modal,
  call,
  lang,
  setLang,
  t,
  values,
  zone,
} from "./ui";
import "./style.css";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: 0 } },
});
const isAdmin = area === "admin";
export type NavItem = [string, LucideIcon];
function Brand({ name, icon }: { name: string; icon?: string }) {
  return (
    <div className="brand">
      {icon ? (
        <span className="brandStamp">{icon}</span>
      ) : (
        <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden>
          <path
            fill="currentColor"
            d="M2 4h11l9 12-6 8zM18 26l6-8 14 18H27zM2 36l10-13 5 7-4 6zM23 10l5-6h10L28 17z"
          />
        </svg>
      )}
      <b>{name}</b>
    </div>
  );
}

function Globe() {
  const points = [];
  for (let i = 0; i < 1300; i++) {
    const h = i / 650 - 1,
      a = i * 2.39996,
      r = Math.sqrt(1 - h * h),
      x = r * Math.cos(a),
      z = r * Math.sin(a);
    if (z < 0) continue;
    const n =
      Math.cos(7 * x - 3 * h) + Math.sin(9 * h + x) + Math.sin(12 * x + 8 * h);
    points.push(
      <circle
        key={i}
        cx={230 + 170 * x}
        cy={204 + 170 * h}
        r={n > 0 ? 2.65 : 1.05}
        fill="currentColor"
        opacity={(n > 0 ? 0.95 : 0.42) * (0.35 + 0.65 * z)}
      />,
    );
  }
  return (
    <svg className="globe" aria-hidden viewBox="0 0 460 410">
      <g
        transform="rotate(-24 230 204)"
        fill="none"
        stroke="currentColor"
        strokeWidth=".75"
        opacity=".48"
      >
        {[170, 137, 80, 32].map((x) => (
          <ellipse key={x} cx="230" cy="204" rx={x} ry="170" />
        ))}
        {[-115, -62, 0, 62, 115].map((y) => (
          <ellipse
            key={y}
            cx="230"
            cy={204 + y}
            rx={Math.sqrt(170 ** 2 - y ** 2)}
            ry={18}
          />
        ))}
        <ellipse cx="230" cy="204" rx="224" ry="72" strokeWidth="1.8" />
      </g>
      {points}
      <circle cx="83" cy="312" r="7" fill="#67f4ce" />
      <circle cx="397" cy="95" r="4" fill="white" />
    </svg>
  );
}

function Welcome({ s, reload }: { s: State; reload: () => void }) {
  const [mode, change] = useState(
      s.setup && isAdmin
        ? "prepare"
        : !isAdmin &&
            location.pathname === "/register" &&
            s.settings[0].registration
          ? "register"
          : !isAdmin &&
              new URLSearchParams(location.search).get("mode") === "reset"
            ? "reset"
            : "login",
    ),
    [secret, setSecret] = useState(""),
    [error, setError] = useState(""),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(false);
  const setup = mode === "prepare" || mode === "setup",
    signup = mode === "register",
    verify = signup || mode === "reset";
  const fields: Field[] = [["email", "email", "", "email"]];
  if (setup) fields.push(["key", "key", "", "password"]);
  if (mode !== "prepare")
    fields.push([
      "password",
      mode === "login" ? "password" : "newPass",
      "",
      "password",
    ]);
  if (mode === "setup" || (isAdmin && mode === "login"))
    fields.push(["code", "factor"]);
  else if (verify) fields.push(["code", "code"]);
  else if (!isAdmin) fields.push(["codeOpt", "factor"]);
  const terms =
    lang() === "zh-CN"
      ? s.settings[0].policy || s.settings[0].policy_en
      : s.settings[0].policy_en || s.settings[0].policy;
  if (signup && terms) fields.push(["accepted", "agree", false, "checkbox"]);
  if (signup)
    fields.push([
      "uidOpt",
      "inviteOpt",
      new URLSearchParams(location.search).get("ref") ?? "",
      "text",
    ]);
  function switchTo(m: string) {
    const url = new URL(location.href);
    url.pathname = m === "register" ? "/register" : "/login";
    if (m === "reset") url.searchParams.set("mode", "reset");
    else url.searchParams.delete("mode");
    history.replaceState(null, "", url);
    change(m);
    setError("");
    setMsg("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sending = (e.nativeEvent as SubmitEvent).submitter?.id === "send";
    const data = values(e.currentTarget, fields);
    setBusy(true);
    setError("");
    setMsg("");
    try {
      if (sending) {
        await call("code", { email: data.email, purpose: mode });
        setMsg(t("inboxHint"));
        return;
      }
      const result = await call(mode, {
        ...data,
        code: data.code ?? data.codeOpt ?? "",
        ref: String(data.uidOpt || "").trim(),
        lang: lang(),
      });
      if (mode === "prepare") {
        setSecret(result.secret!);
        change("setup");
      } else if (mode === "setup") {
        setSecret(result.secret!);
        change("backup");
      } else if (mode === "reset") {
        switchTo("login");
        setMsg(t("done"));
      } else reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="welcome">
      <section className="poster">
        <Brand name={s.settings[0].name} icon={s.settings[0].branding.icon} />
        <div>
          <h1>{t(isAdmin ? "admin" : "portalEntry")}</h1>
          <p>{t(isAdmin ? "adminIntro" : "intro")}</p>
        </div>
        <Globe />
        <small>
          {t(s.integration ? "integration" : "local")} ·{" "}
          {s.integration ? "0.4" : "0.3"}
        </small>
      </section>
      <section className="signin">
        <div className="loginbox">
          <div className="mark">
            {isAdmin ? <ShieldCheck /> : <UserRound />}
          </div>
          <h2>{t(mode)}</h2>
          {s.setup && !isAdmin ? (
            <p>{t("first")}</p>
          ) : mode === "backup" ? (
            <>
              <p>{t("copySecret")}</p>
              <Secret value={secret} />
              <Button onClick={reload}>{t("yes")}</Button>
            </>
          ) : (
            <>
              {setup && (
                <p>{t(mode === "prepare" ? "setupHint" : "verification")}</p>
              )}
              {secret && <Secret value={secret} />}
              {signup && terms && <p>{terms}</p>}
              <form onSubmit={submit}>
                <Fields fields={fields} />
                {msg && <p role="status">{msg}</p>}
                {error && <p role="alert">{error}</p>}
                {verify && s.integration && <p>{t("testInbox")}</p>}
                {verify && !s.integration && (
                  <Button
                    id="send"
                    variant="outline"
                    formNoValidate
                    disabled={busy}
                  >
                    {t("send")}
                  </Button>
                )}
                <Button disabled={busy}>
                  {t(busy ? "loading" : mode)}
                  <ArrowRight />
                </Button>
              </form>
              {!isAdmin && (
                <div className="between">
                  {mode !== "login" ? (
                    <Button variant="ghost" onClick={() => switchTo("login")}>
                      {t("login")}
                    </Button>
                  ) : (
                    <>
                      {s.settings[0].registration && (
                        <Button
                          variant="ghost"
                          onClick={() => switchTo("register")}
                        >
                          {t("register")}
                        </Button>
                      )}
                      <Button variant="ghost" onClick={() => switchTo("reset")}>
                        {t("reset")}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          <a
            className="other"
            href={
              (isAdmin ? "/dashboard" : (s.siteURL ?? "/")) + "?lang=" + lang()
            }
          >
            {t(isAdmin ? "portalEntry" : "viewSite")} <ChevronRight />
          </a>
        </div>
      </section>
    </main>
  );
}
export function mount(
  Content: ComponentType<PageProps>,
  nav: (s: State) => NavItem[],
) {
  function App() {
    useTranslation(undefined, { i18n });
    const [dark, setDark] = useState(localStorage.getItem("xp-dark") === "1"),
      [open, setOpen] = useState(false),
      [filter, searchMenu] = useState(""),
      [cmd, ask] = useState<Command>(),
      [page, setPage] = useState(location.hash.slice(1)),
      [toast, notify] = useState("");
    const requested = page || (isAdmin ? "home" : "portal");
    const view =
      !isAdmin &&
      ![
        "portal",
        "shop",
        "orders",
        "subscriptions",
        "walletPage",
        "reviews",
        "guide",
        "devices",
        "notice",
        "rewards",
        "supportPage",
        "account",
      ].includes(requested)
        ? "portal"
        : requested;
    const q = useQuery({
      queryKey: [area, view],
      queryFn: () => call("", undefined, new URLSearchParams({ view })),
      refetchInterval: ({ state: { data } }) => {
        if (!data?.me) return false;
        if (view === "system" && data.backup?.state === "processing")
          return 2500;
        if (
          ["portal", "orders"].includes(view) &&
          data.orders?.some((o) => o.status === "processing")
        )
          return 5000;
        return ["nodes", "fleet", "system", "tasks"].includes(view)
          ? 30000
          : false;
      },
      refetchOnWindowFocus: (query) => !!query.state.data?.me,
    });
    const actor = q.data?.me?.[0]?.id;
    const [visible, observe] = useState(false);
    useEffect(() => {
      const el = document.querySelector(".nodeOverview");
      if (!el) {
        observe(false);
        return;
      }
      const io = new IntersectionObserver(([entry]) =>
        observe(entry.isIntersecting),
      );
      io.observe(el);
      return () => io.disconnect();
    }, [view, actor, q.data?.services?.length]);
    const live = useQuery({
      queryKey: [area, "node-health", actor, view],
      enabled:
        !!actor &&
        !isAdmin &&
        visible &&
        ["portal", "subscriptions"].includes(view),
      queryFn: async () => {
        const data = await call(
          "",
          undefined,
          new URLSearchParams({ view: "live" }),
        );
        if (data.actor !== actor) {
          location.reload();
          throw Error(t("loginError"));
        }
        return data.locations ?? [];
      },
      refetchInterval: 15000,
    });
    const s =
        q.data && live.isError && live.errorUpdatedAt > q.dataUpdatedAt
          ? {
              ...q.data,
              locations: q.data.locations?.map((n) => ({
                ...n,
                observed: false,
                available: false,
              })),
            }
          : q.data && live.data && live.dataUpdatedAt > q.dataUpdatedAt
            ? { ...q.data, locations: live.data }
            : q.data,
      me = s?.me?.[0],
      brand = s?.settings[0];
    const entries = s && me ? nav(s) : [],
      selected = entries.find(([k]) => k === page)?.[0] ?? entries[0]?.[0];
    const go = (v: string) => {
      location.hash = v;
      setPage(v);
      setOpen(false);
      searchMenu("");
      window.scrollTo(0, 0);
    };
    useEffect(() => {
      const f = () => {
        if (location.hash.slice(1) === page) return;
        const event = new Event("xp:leave", { cancelable: true });
        if (!window.dispatchEvent(event)) {
          history.pushState(null, "", "#" + page);
          return;
        }
        setPage(location.hash.slice(1));
        setOpen(false);
      };
      window.addEventListener("hashchange", f);
      return () => window.removeEventListener("hashchange", f);
    }, [page]);
    const drawer = useRef<HTMLElement>(null),
      toggle = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      if (!open) return;
      const panel = drawer.current;
      if (!panel) return;
      const screen = window.matchMedia("(max-width: 900px)");
      const close = () => setOpen(false);
      screen.addEventListener("change", close);
      panel.querySelector<HTMLInputElement>("input")?.focus();
      const trap = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
          return;
        }
        if (e.key !== "Tab") return;
        const elements = Array.from(
          panel.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled),input",
          ),
        ).filter((x) => x.offsetWidth);
        const first = elements[0],
          last = elements.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      };
      document.addEventListener("keydown", trap);
      return () => {
        screen.removeEventListener("change", close);
        document.removeEventListener("keydown", trap);
        toggle.current?.focus();
      };
    }, [open]);
    useEffect(() => {
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      localStorage.setItem("xp-dark", dark ? "1" : "0");
    }, [dark]);
    // A view change is a loading gap, not a new login. Preserve an open
    // checkout across the redirect from the public pricing page.
    const sessionActor = useRef<number | undefined>(undefined);
    useEffect(() => {
      if (!q.data || (me && sessionActor.current === me.id)) return;
      sessionActor.current = me?.id;
      if (me) {
        void setLang(me.lang);
        if (!isAdmin && location.pathname !== "/dashboard") {
          const p = new URLSearchParams(location.search);
          const id = Number(p.get("plan")),
            rev = Number(p.get("rev"));
          history.replaceState(null, "", "/dashboard" + location.hash);
          if (Number.isSafeInteger(id) && id > 0) {
            const item = s?.plans.find((x) => x.id === id && !x.addon);
            go("shop");
            if (!item || rev !== item.revision) {
              notify(t("changed"));
              ask(undefined);
              return;
            }
            ask({
              title: "buy",
              action: "order",
              hint:
                bilingual(item.name, item.en) +
                " · " +
                (item.product === "lifetime"
                  ? t("lifetime")
                  : item.months + " " + t("month")) +
                " · " +
                (item.trial ? t("trial") : money(item.price, item.currency)) +
                "\n" +
                t("quote"),
              fields: item.trial ? [] : [["coupon", "coupon"]],
              data: { id, revision: rev, key: crypto.randomUUID() },
              after: () => go("orders"),
            });
            return;
          }
        }
      }
      ask(undefined);
    }, [me?.id, !!q.data]);
    const announcement = brand ? bilingual(brand.notice, brand.notice_en) : "";
    useEffect(() => {
      if (
        !isAdmin &&
        selected === "portal" &&
        me &&
        brand &&
        announcement &&
        me.notice_read < brand.notice_version
      ) {
        ask((previous) =>
          previous && previous.action !== "readNotice"
            ? previous
            : {
                title: "readNotice",
                action: "readNotice",
                data: { revision: brand.notice_version },
                hint: announcement,
              },
        );
      }
    }, [
      selected,
      me?.id,
      me?.notice_read,
      brand?.notice_version,
      announcement,
    ]);
    useEffect(() => {
      if (!toast) return;
      const id = setTimeout(() => notify(""), 3000);
      return () => clearTimeout(id);
    }, [toast]);
    useEffect(() => {
      if (brand) {
        document.title =
          (selected ? t(selected) : t(isAdmin ? "admin" : "portalEntry")) +
          " · " +
          brand.name;
        document.documentElement.style.setProperty("--accent", brand.color);
      }
    }, [brand, selected, lang()]);
    const reload = () => {
      void q.refetch();
    };
    if (!s)
      return (
        <main className="center">
          {q.isError ? (
            <Button onClick={reload}>{t("retry")}</Button>
          ) : (
            t("loading")
          )}
        </main>
      );
    zone(me?.zone ?? s.settings[0].timezone);
    const tools = (
      <div className="tools">
        <Button
          variant="ghost"
          aria-label={t("switch")}
          onClick={async () => {
            const next = lang() === "zh-CN" ? "en-US" : "zh-CN";
            await setLang(next);
            if (me)
              await call("preferences", {
                zone: me.zone,
                marketing: me.marketing,
                lang: next,
              })
                .then(reload)
                .catch(() => notify(t("failed")));
          }}
        >
          <Globe2 />
          {lang() === "zh-CN" ? "EN" : "中文"}
        </Button>
        <Button
          variant="ghost"
          aria-label={t(dark ? "light" : "dark")}
          onClick={() => setDark(!dark)}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
      </div>
    );
    if (!me)
      return (
        <>
          <div className="topTools">{tools}</div>
          <Welcome s={s} reload={reload} />
        </>
      );
    return (
      <div className={brand?.branding.compact ? "shell compact" : "shell"}>
        {open && (
          <button
            className="scrim"
            aria-hidden="true"
            tabIndex={-1}
            aria-label={t("close")}
            onClick={() => setOpen(false)}
          />
        )}
        <aside ref={drawer} id="navigation" className={open ? "opened" : ""}>
          {open && (
            <Button
              variant="ghost"
              aria-label={t("close")}
              onClick={() => setOpen(false)}
            >
              <X />
            </Button>
          )}
          <a
            href={(s.siteURL ?? "/") + "?lang=" + lang()}
            aria-label={t("viewSite")}
          >
            <Brand name={brand!.name} icon={brand!.branding.icon} />
          </a>
          <input
            className="menuSearch"
            type="search"
            aria-label={t("menuSearch")}
            placeholder={t("menuSearch")}
            value={filter}
            onChange={(e) => searchMenu(e.target.value)}
          />
          <nav>
            {Object.entries(
              isAdmin
                ? {
                    workspace: [
                      "home",
                      "people",
                      "plans",
                      "directory",
                      "catalog",
                    ],
                    paymentsGroup: [
                      "orders",
                      "financePage",
                      "giftCards",
                      "refundQueue",
                      "reports",
                      "marketing",
                    ],
                    infrastructure: ["nodes", "fleet", "reviews", "activity"],
                    helpGroup: ["tickets", "library"],
                    preferencesGroup: [
                      "site",
                      "branding",
                      "studio",
                      "tasks",
                      "team",
                      "system",
                      "account",
                    ],
                  }
                : {
                    workspace: ["portal", "shop", "orders", "walletPage"],
                    infrastructure: ["subscriptions", "guide", "devices"],
                    helpGroup: [
                      "notice",
                      "rewards",
                      "supportPage",
                      "reviews",
                      "account",
                    ],
                  },
            ).map(([label, keys]) => {
              const items = (keys ?? [])
                .map((k) => entries.find((item) => item[0] === k))
                .filter(
                  (x): x is NavItem =>
                    !!x &&
                    t(x[0]).toLowerCase().includes(filter.trim().toLowerCase()),
                );
              return items.length ? (
                <section key={label}>
                  <h3>{t(label)}</h3>
                  {items.map(([k, Icon]) => (
                    <button
                      key={k}
                      aria-current={selected === k ? "page" : undefined}
                      onClick={() => go(k)}
                    >
                      <Icon />
                      {t(k)}
                    </button>
                  ))}
                </section>
              ) : null;
            })}
            {filter &&
              !entries.some(([k]) =>
                t(k).toLowerCase().includes(filter.trim().toLowerCase()),
              ) && <p className="empty">{t("empty")}</p>}
          </nav>
          <div className="profile">
            <div className="avatar">{me.email[0].toUpperCase()}</div>
            <div>
              <b>{me.email}</b>
              <small>{t(me.role)}</small>
            </div>
            <Button
              aria-label={t("logout")}
              variant="ghost"
              onClick={async () => {
                await call("logout");
                client.clear();
                location.replace(location.pathname);
              }}
            >
              <LogOut />
            </Button>
          </div>
        </aside>
        <main className="content" inert={open}>
          <div className="top">
            <Button
              ref={toggle}
              aria-expanded={open}
              aria-controls="navigation"
              className="toggle"
              variant="ghost"
              aria-label={t("menu")}
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </Button>
            <h1>{t(selected)}</h1>
            <div className="sandbox">
              {t(s.integration ? "integration" : "local")}
            </div>
            {tools}
          </div>
          <div className="canvas">
            {q.isError && <p role="alert">{t("failed")}</p>}
            <Content
              key={me.id + "/" + selected}
              s={s}
              page={selected}
              go={go}
              ask={ask}
            />
          </div>
        </main>
        {cmd && (
          <Modal
            key={cmd.action + cmd.title}
            cmd={cmd}
            finish={(ok) => {
              ask(undefined);
              if (ok) {
                reload();
                notify(t("done"));
              }
            }}
          />
        )}
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </div>
    );
  }
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}
export { Globe };
