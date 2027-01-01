import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Monitor,
  Smartphone,
  Tablet,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Trash2,
  Plus,
  Check,
  ExternalLink,
} from "lucide-react";
import { Store } from "../shared/site/Store";
import { Visual } from "../shared/site/Visual";
import {
  arranged,
  type Design,
  type Pair,
  type Story,
  type SiteModel,
  type StudioState,
  type Theme,
} from "../shared/site/model";
import baseCSS from "../shared/site/style.css?inline";
import { Button, t, call, date, lang, pass, download } from "../shared/ui";
import type { PageProps } from "../shared/model";
import "./studio.css";

const names: Record<string, string> = {
  hero: "designHero",
  benefits: "designBenefits",
  plans: "designPlans",
  status: "designHealth",
  notice: "designNotice",
  guide: "designGuide",
  coverage: "designCoverage",
  downloads: "designDownloads",
  faq: "designFaq",
};
const tabs = [
  "designTheme",
  "designSections",
  "designBrand",
  "designContact",
  "designSEO",
  "designHistory",
];
const templateNames: Theme[] = ["aurora", "minimal", "enterprise"];
const pair = (zh = "", en = ""): Pair => ({ zh, en });
const empty = (): Story => ({ title: pair(), text: pair() });
function swap<T>(a: T[], i: number, j: number) {
  const b = a.slice();
  if (j >= 0 && j < a.length) [b[i], b[j]] = [b[j], b[i]];
  return b;
}
async function picture(file: File, icon: boolean) {
  if (
    !["image/png", "image/jpeg"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw Error(t("designLimit"));
  const bits = await createImageBitmap(file);
  const scale = Math.min(
    1,
    (icon ? 192 : 1440) / Math.max(bits.width, bits.height),
  );
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bits.width * scale));
  c.height = Math.max(1, Math.round(bits.height * scale));
  c.getContext("2d")!.drawImage(bits, 0, 0, c.width, c.height);
  bits.close();
  const result = c.toDataURL(icon ? "image/png" : "image/jpeg", 0.8);
  if (result.length > 320000) throw Error(t("designLimit"));
  return result;
}
function Preview({
  model,
  en,
  size,
  select,
  path,
}: {
  model: SiteModel;
  en: boolean;
  size: number;
  select: (key: string) => void;
  path: string;
}) {
  const [doc, ready] = useState<Document | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, zoom] = useState(1);
  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() =>
      zoom(Math.min(1, el.clientWidth / size)),
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [size]);
  useEffect(() => {
    doc?.defaultView?.scrollTo(0, 0);
  }, [doc, path]);
  return (
    <div className="studio-view" ref={box}>
      <iframe
        title={t("designPreview")}
        sandbox="allow-same-origin"
        srcDoc="<!doctype html><html><head></head><body></body></html>"
        onLoad={(e) => ready(e.currentTarget.contentDocument)}
        style={{
          width: size,
          height: 100 / Math.max(0.1, scale) + "%",
          transform: "scale(" + scale + ") translateX(-50%)",
        }}
      />
      {doc &&
        createPortal(
          <>
            <style>
              {baseCSS +
                " .part:hover{outline:3px solid #5793ff;outline-offset:-3px;cursor:pointer} .part{scroll-margin-top:8px}"}
            </style>
            <Store model={model} en={en} preview={select} path={path} />
          </>,
          doc.body,
        )}
    </div>
  );
}
type DictKey = "features" | "questions" | "custom";
export function Studio({ ask, s }: PageProps) {
  const [data, load] = useState<StudioState>(),
    [draft, update] = useState<Design>(),
    [error, fail] = useState(""),
    [success, tell] = useState(""),
    [busy, wait] = useState(false);
  const [tab, choose] = useState(0),
    [block, focus] = useState(""),
    [langKey, locale] = useState<"zh" | "en">(lang() === "zh-CN" ? "zh" : "en");
  const [size, resize] = useState(1280),
    [wide, expand] = useState(false),
    [path, navigate] = useState("/");
  const [past, undo] = useState<Design[]>([]),
    [future, redo] = useState<Design[]>([]);
  const drag = useRef("");
  const d = draft;
  const dirty = d && data && d !== data.model.design;
  async function read() {
    wait(true);
    fail("");
    try {
      const next = (await call(
        "",
        undefined,
        new URLSearchParams({ studio: "1" }),
      )) as unknown as StudioState;
      if (!next.model) throw Error(t("forbidden"));
      load(next);
      update(next.model.design);
      undo([]);
      redo([]);
      focus("");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void read();
  }, []);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const leaving = (event: MouseEvent) => {
      const el = event.target as Element;
      if (
        el.closest(
          ".shell aside nav button,.shell aside button[aria-label='" +
            t("logout") +
            "']",
        ) &&
        !window.confirm(t("designLeave"))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onHistory = (event: Event) => {
      if (!window.confirm(t("designLeave"))) event.preventDefault();
    };
    if (dirty) {
      window.addEventListener("xp:leave", onHistory);
      window.addEventListener("beforeunload", guard);
      document.addEventListener("click", leaving, true);
    }
    return () => {
      window.removeEventListener("xp:leave", onHistory);
      window.removeEventListener("beforeunload", guard);
      document.removeEventListener("click", leaving, true);
    };
  }, [dirty]);
  if (!data || !d)
    return (
      <div className="panel">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <Button onClick={read}>{t("retry")}</Button>
          </>
        ) : (
          t("loading")
        )}
      </div>
    );
  const model = data.model;
  const live = data.history[0]?.id ?? 0;
  const en = langKey === "en";
  const label = (s: string) => t(names[s] ?? "designNew");
  function change(delta: Partial<Design>) {
    undo((a) => [...a.slice(-39), d!]);
    redo([]);
    update({ ...d!, ...delta });
    tell("");
    fail("");
  }
  const chooseBlock = (id: string) => {
    if (id === "terms") {
      choose(3);
      return;
    }
    if (!d.layout.includes(id)) return;
    choose(1);
    focus(id);
  };
  function action(name: string, id?: number) {
    const design = JSON.stringify(d);
    if (new Blob([design]).size > 524288 && name !== "restoreSite") {
      fail(t("designLimit"));
      return;
    }
    const payload: Record<string, number | string> =
      id === undefined
        ? { revision: data!.revision, design }
        : { revision: data!.revision, id };
    if (name === "saveSite") {
      wait(true);
      fail("");
      call(name, payload)
        .then((res) => {
          load({
            ...data!,
            revision: res.id!,
            model: { ...model, design: d! },
          });
          tell(t("designSaved"));
        })
        .catch((e) => fail(e.message))
        .finally(() => wait(false));
    } else
      ask({
        action: name,
        title: name,
        hint:
          id === undefined
            ? t(
                d!.enabled
                  ? s.integration
                    ? "onlinePublish"
                    : "designPublic"
                  : "designOff",
              )
            : t("designVersionHint") + " #" + id,
        data: payload,
        fields: [pass],
        after: () => {
          tell("");
          void read();
        },
      });
  }
  async function importDesign(file: File) {
    if (file.size > 524288) {
      fail(t("designLimit"));
      return;
    }
    wait(true);
    try {
      const result = (await call("validateSite", {
        design: await file.text(),
      })) as unknown as { design: Design };
      change(result.design);
      focus("");
      tell(t("designValidate"));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function input(
    title: string,
    value: string,
    put: (s: string) => void,
    area = false,
    placeholder = "",
  ) {
    const common = {
      value,
      placeholder,
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => put(e.target.value),
    };
    return (
      <label>
        {t(title)}
        {area ? (
          <textarea rows={3} maxLength={1600} {...common} />
        ) : (
          <input maxLength={240} {...common} />
        )}
      </label>
    );
  }
  function copy(key: string, title: string, area = false) {
    const obj = d!.copy[key];
    return input(
      title,
      obj[langKey],
      (v) => change({ copy: { ...d!.copy, [key]: { ...obj, [langKey]: v } } }),
      area,
    );
  }
  function pictureField(key: "logo" | "cover" | "share", title: string) {
    return (
      <div className="studio-file">
        <label>
          {t(title)}
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              wait(true);
              try {
                change({ [key]: await picture(file, key === "logo") });
              } catch (e) {
                fail((e as Error).message);
              } finally {
                wait(false);
              }
            }}
          />
        </label>
        {d![key] && (
          <div className="between">
            <img src={d![key]} alt="" />
            <Button variant="ghost" onClick={() => change({ [key]: "" })}>
              {t("designClear")}
            </Button>
          </div>
        )}
      </div>
    );
  }
  function moves(i: number, total: number, shift: (j: number) => void) {
    return (
      <>
        <button
          aria-label={t("designUp")}
          disabled={!i}
          onClick={() => shift(i - 1)}
        >
          <ArrowUp />
        </button>
        <button
          aria-label={t("designDown")}
          disabled={i === total - 1}
          onClick={() => shift(i + 1)}
        >
          <ArrowDown />
        </button>
      </>
    );
  }
  function story(k: DictKey, i: number) {
    const row = d![k][i];
    if (!row) return null;
    const write = (key: "title" | "text", v: string) =>
      change({
        [k]: d![k].map((x, n) =>
          n === i ? { ...x, [key]: { ...x[key], [langKey]: v } } : x,
        ),
      });
    const remove = () => {
      const list = d![k].filter((_, n) => i !== n);
      if (k !== "custom") {
        change({ [k]: list });
        return;
      }
      const remap = (a: string[]) =>
        a
          .filter((x) => x !== "extra" + i)
          .map((x) =>
            x.startsWith("extra") && Number(x.slice(5)) > i
              ? "extra" + (Number(x.slice(5)) - 1)
              : x,
          );
      change({
        custom: list,
        layout: remap(d!.layout),
        hidden: remap(d!.hidden),
      });
      focus("");
    };
    return (
      <div className="studio-item" key={i}>
        <div className="studio-tools">
          <b>#{i + 1}</b>
          {k !== "custom" &&
            moves(i, d![k].length, (j) => change({ [k]: swap(d![k], i, j) }))}
          <button aria-label={t("designRemove")} onClick={remove}>
            <Trash2 />
          </button>
        </div>
        {input(
          k === "questions" ? "designQuestion" : "designHeading",
          row.title[langKey],
          (v) => write("title", v),
        )}
        {input(
          k === "questions" ? "designAnswer" : "designText",
          row.text[langKey],
          (v) => write("text", v),
          true,
        )}
      </div>
    );
  }
  const panel = (id: string) => {
    const k =
      id === "benefits" ? "features" : id === "faq" ? "questions" : undefined;
    const products = arranged(d, model.plans);
    return (
      <>
        <Button variant="ghost" onClick={() => focus("")}>
          <ChevronLeft />
          {t("designBack")}
        </Button>
        <h3>{label(id)}</h3>
        {id === "hero" ? (
          <>
            {copy("headline", "headline")}
            {copy("intro", "designSubtitle", true)}
            {copy("cta", "designButton")}
            <label>
              {t("designTarget")}
              <select
                value={d.target || "/pricing"}
                onChange={(e) => change({ target: e.target.value })}
              >
                {[
                  "/pricing",
                  "/download",
                  "/docs",
                  "/dashboard",
                  "/login",
                  "/register",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {pictureField("cover", "designImage")}
          </>
        ) : id.startsWith("extra") ? (
          story("custom", Number(id.slice(5)))
        ) : (
          copy(id, "designHeading")
        )}
        {k && (
          <>
            {d[k].map((_, i) => story(k, i))}
            <Button
              variant="outline"
              disabled={d[k].length >= (k === "features" ? 9 : 25)}
              onClick={() => change({ [k]: [...d[k], empty()] })}
            >
              <Plus />
              {t("designAddItem")}
            </Button>
          </>
        )}
        {id === "coverage" && (
          <label className="check">
            <input
              type="checkbox"
              checked={d.map}
              onChange={(e) => change({ map: e.target.checked })}
            />
            {t("designMap")}
          </label>
        )}
        {id === "plans" && (
          <>
            {copy("recommend", "designRec")}
            <label>
              {t("designFeatured")}
              <select
                value={d.featured}
                onChange={(e) => change({ featured: Number(e.target.value) })}
              >
                <option value={0}>{t("designNone")}</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {en ? p.en : p.name}
                  </option>
                ))}
              </select>
            </label>
            {!products.length && <p>{t("designNoPlan")}</p>}
            {products.map((p, i) => (
              <div className="studio-tools" key={p.id}>
                <b>{en ? p.en : p.name}</b>
                {moves(i, products.length, (j) =>
                  change({ order: swap(products, i, j).map((p) => p.id) }),
                )}
              </div>
            ))}
          </>
        )}
        {[
          "plans",
          "notice",
          "downloads",
          "status",
          "guide",
          "coverage",
        ].includes(id) && <p>{t("designNote")}</p>}
      </>
    );
  };

  let body: ReactNode;
  switch (tab) {
    case 0:
      body = (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={d.enabled}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
            {t("designEnable")}
          </label>
          {templateNames.map((theme, i) => (
            <button
              className={"studio-pick " + theme}
              aria-pressed={d.theme === theme}
              key={theme}
              onClick={() => {
                change({ theme, color: "" });
                navigate("/");
              }}
            >
              <span>
                <Visual theme={theme} />
              </span>
              <div>
                <strong>{theme[0].toUpperCase() + theme.slice(1)}</strong>
                {d.theme === theme && <Check />}
                <small>
                  {t(["designArtA", "designArtM", "designArtE"][i])}
                </small>
              </div>
            </button>
          ))}
          <p>{t("designTips")}</p>
        </>
      );
      break;
    case 1:
      body = block ? (
        panel(block)
      ) : (
        <>
          {d.layout.map((id, i) => (
            <div
              className="studio-tools"
              key={id}
              data-block={id}
              draggable
              onDragStart={() => (drag.current = id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const a = d.layout.slice(),
                  from = a.indexOf(drag.current);
                if (from === -1) return;
                a.splice(from, 1);
                a.splice(i, 0, drag.current);
                change({ layout: a });
                drag.current = "";
              }}
            >
              <button className="select-block" onClick={() => focus(id)}>
                {id.startsWith("extra")
                  ? d.custom[Number(id.slice(5))].title[langKey] || label(id)
                  : label(id)}
                <ChevronRight />
              </button>
              {moves(i, d.layout.length, (j) =>
                change({ layout: swap(d.layout, i, j) }),
              )}
              <button
                aria-label={t(
                  d.hidden.includes(id) ? "designShow" : "designHide",
                )}
                onClick={() =>
                  change({
                    hidden: d.hidden.includes(id)
                      ? d.hidden.filter((x) => x !== id)
                      : [...d.hidden, id],
                  })
                }
              >
                {d.hidden.includes(id) ? <EyeOff /> : <Eye />}
              </button>
            </div>
          ))}
          <Button
            variant="outline"
            disabled={d.custom.length >= 8}
            onClick={() => {
              const id = "extra" + d.custom.length;
              change({
                layout: [...d.layout, id],
                custom: [
                  ...d.custom,
                  { title: pair("自定义内容", "Custom content"), text: pair() },
                ],
              });
              focus(id);
            }}
          >
            <Plus />
            {t("designAdd")}
          </Button>
        </>
      );
      break;
    case 2:
      body = (
        <>
          {input(
            "siteName",
            d.name,
            (v) => change({ name: v }),
            false,
            model.base[0].name,
          )}
          <label>
            {t("color")}
            <input
              type="color"
              value={
                d.color ||
                {
                  aurora: "#9adfff",
                  minimal: "#125b53",
                  enterprise: "#1452c7",
                }[d.theme]
              }
              onChange={(e) => change({ color: e.target.value })}
            />
          </label>
          <Button variant="outline" onClick={() => change({ color: "" })}>
            {t("designPalette")}
          </Button>
          <p>{t("designImageHint")}</p>
          {pictureField("logo", "designLogo")}
          {pictureField("cover", "designImage")}
          {copy("footer", "designFoot")}
        </>
      );
      break;
    case 3:
      body = (
        <>
          {input("designEmail", d.email, (email) => change({ email }))}
          {input("designTG", d.telegram, (telegram) => change({ telegram }))}
          {input(
            "designChat",
            d.chat,
            (chat) => change({ chat }),
            false,
            "https://",
          )}
          {copy("terms", "designTerms", true)}
          {copy("privacy", "designPrivacy", true)}
        </>
      );
      break;
    case 4:
      body = (
        <>
          {copy("title", "designTitle")}
          {copy("description", "designDesc", true)}
          {pictureField("share", "designShare")}
          {input(
            "designDomain",
            d.domain,
            (domain) => change({ domain }),
            false,
            "example.com",
          )}
          {input(
            "designPortal",
            d.portal,
            (portal) => change({ portal }),
            false,
            "app.example.com",
          )}
          <p>{t(s.integration ? "onlineDomains" : "designDomainsHint")}</p>
          <div className="studio-item">
            <b>{d.copy.title[langKey] || d.name || model.base[0].name}</b>
            <small>{d.domain || location.host}</small>
            <p>{d.copy.description[langKey] || d.copy.intro[langKey]}</p>
            {d.portal && <small>{d.portal}/dashboard</small>}
          </div>
        </>
      );
      break;
    default:
      body = (
        <>
          <Button variant="outline" onClick={() => download("storefront", d)}>
            {t("designExport")}
          </Button>
          <label>
            {t("designLoad")}
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importDesign(f);
                e.target.value = "";
              }}
            />
          </label>
          <Button variant="outline" onClick={() => change(data.defaults)}>
            {t("designReset")}
          </Button>
          <Button variant="ghost" onClick={read}>
            {t("designRetry")}
          </Button>
          <p>{t("designVersionHint")}</p>
          {[
            ...data.history,
            { id: 0, theme: "aurora", created: "", actor: 0 },
          ].map((x) => (
            <div key={x.id} className="studio-item">
              <b>
                #{x.id} · {x.theme}
              </b>
              <small>
                {x.created && date(x.created) + " · UID " + x.actor}
              </small>
              {x.id === live && !dirty && data.revision === live ? (
                <p>{t("designLive")}</p>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => action("restoreSite", x.id)}
                >
                  {t("restoreSite")}
                </Button>
              )}
            </div>
          ))}
        </>
      );
  }
  return (
    <div className={"studio" + (wide ? " enlarged" : "")}>
      <div className="studio-actions">
        <div>
          <b>
            {t("designLive")} #{live}
          </b>
          <small>
            {dirty
              ? t("designDirty")
              : data.revision !== live
                ? t("designDraft") + " #" + data.revision
                : d.theme}
          </small>
        </div>
        <Button
          variant="ghost"
          aria-label={t("designUndo")}
          disabled={!past.length || busy}
          onClick={() => {
            redo([d, ...future]);
            update(past.at(-1));
            undo(past.slice(0, -1));
            focus("");
          }}
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          aria-label={t("designRedo")}
          disabled={!future.length || busy}
          onClick={() => {
            undo([...past, d]);
            update(future[0]);
            redo(future.slice(1));
            focus("");
          }}
        >
          <Redo2 />
        </Button>
        <a
          href={(s.siteURL ?? "/") + "?lang=" + document.documentElement.lang}
          target="_blank"
          rel="noreferrer"
        >
          {t("viewSite")}
          <ExternalLink />
        </a>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => action("saveSite")}
        >
          {t("saveSite")}
        </Button>
        <Button disabled={busy} onClick={() => action("publishSite")}>
          {t("publishSite")}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {success && <p role="status">{success}</p>}
      <div className="studio-grid">
        <div className="studio-controls">
          <div className="studio-tabs">
            {tabs.map((key, i) => (
              <button
                key={key}
                aria-pressed={i === tab}
                onClick={() => {
                  choose(i);
                  focus("");
                }}
              >
                {t(key)}
              </button>
            ))}
          </div>
          <fieldset disabled={busy} key={tab + block}>
            {body}
          </fieldset>
        </div>
        <div className="studio-stage">
          <div className="studio-bar">
            {[Monitor, Tablet, Smartphone].map((Icon, i) => (
              <button
                key={i}
                aria-label={t(
                  ["designWide", "designMedium", "designNarrow"][i],
                )}
                aria-pressed={size === [1280, 768, 360][i]}
                onClick={() => resize([1280, 768, 360][i])}
              >
                <Icon />
              </button>
            ))}
            <select
              aria-label={t("designPreview")}
              value={path}
              onChange={(e) => navigate(e.target.value)}
            >
              {["/", "/pricing", "/download", "/docs", "/status", "/terms"].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
            <select
              aria-label={t("designLanguage")}
              value={langKey}
              onChange={(e) => locale(e.target.value === "zh" ? "zh" : "en")}
            >
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
            <button
              aria-label={t(wide ? "designShrink" : "designExpand")}
              onClick={() => expand(!wide)}
            >
              {wide ? <Minimize2 /> : <Maximize2 />}
            </button>
          </div>
          <Preview
            model={{ ...model, design: d }}
            size={size}
            path={path}
            en={en}
            select={chooseBlock}
          />
        </div>
      </div>
    </div>
  );
}
