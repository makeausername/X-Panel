import { useState } from "react";
import { Button, Panel, Table, Badge, t, pass, bilingual } from "../shared/ui";
import type { PageProps, Field } from "../shared/model";
export function Library({ s, ask }: PageProps) {
  const snippet = s.agents !== undefined,
    edit = ["owner", "ops"].includes(s.me![0].role);
  const card = (kind: "snippet" | "client") => {
    const asset = kind === "client";
    const extra: Field[] = asset
      ? [
          [
            "platform",
            "platform",
            "Windows",
            ["Windows", "Android", "macOS", "iOS", "Linux"],
          ],
          ["version", "version"],
          ["link", "httpsLink", "", "url"],
          ["checksum", "SHA-256"],
        ]
      : [];
    return (
      <Panel
        title={asset ? "clients" : "snippets"}
        tools={
          <Button
            onClick={() =>
              ask({
                title: asset ? "asset" : "snippet",
                action: asset ? "asset" : "snippet",
                fields: [
                  ["name", "cn"],
                  ["en", "en"],
                  ...extra,
                  ["text", "guideText", "", "textarea"],
                  ["guideEn", "guideEn", "", "textarea"],
                ],
              })
            }
          >
            {t("create")}
          </Button>
        }
      >
        <Table
          heads={["name", "body", "status", "action"]}
          rows={s.assets
            .filter((x) => x.kind === kind)
            .map((x) => [
              <>
                <b>{bilingual(x.name, x.en)}</b>
                <small>
                  {x.platform} {x.version}
                </small>
              </>,
              bilingual(x.body, x.body_en),
              <Badge label={x.active ? "active" : "disabled"} />,
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    action: "assetState",
                    title: x.active ? "disableItem" : "publish",
                    hint: x.name,
                    data: { id: x.id, enabled: !x.active },
                  })
                }
              >
                {t(x.active ? "disableItem" : "publish")}
              </Button>,
            ])}
        />
      </Panel>
    );
  };
  return (
    <>
      {edit && card("client")}
      {snippet && card("snippet")}
    </>
  );
}
export function Branding({ s, ask }: PageProps) {
  const b = s.settings[0],
    brand = b.branding;
  const [name, setName] = useState(b.name),
    [headline, zh] = useState(brand.headline ?? ""),
    [headlineEn, en] = useState(brand.headline_en ?? ""),
    [color, paint] = useState(b.color),
    [icon, logo] = useState(brand.icon ?? ""),
    [copy, setCopy] = useState({
      notice: b.notice,
      noticeEn: b.notice_en,
      policy: b.policy,
      policyEn: b.policy_en,
    }),
    [compact, toggle] = useState(!!brand.compact);
  return (
    <Panel title="branding">
      <div className="brandEdit">
        <div className="fields">
          <label>
            {t("siteName")}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={79}
            />
          </label>
          <label>
            {t("badgeIcon")}
            <input
              value={icon}
              maxLength={3}
              onChange={(e) => logo(e.target.value)}
            />
          </label>
          <label>
            {t("color")}
            <input
              value={color}
              type="color"
              onChange={(e) => paint(e.target.value)}
            />
          </label>
          <label>
            {t("headline")}
            <input
              value={headline}
              onChange={(e) => zh(e.target.value)}
              maxLength={140}
            />
          </label>
          <label>
            {t("headlineEn")}
            <input
              value={headlineEn}
              onChange={(e) => en(e.target.value)}
              maxLength={180}
            />
          </label>
          {(["notice", "noticeEn", "policy", "policyEn"] as const).map(
            (key) => (
              <label key={key}>
                {t(key === "notice" ? "noticeText" : key)}
                <textarea
                  value={copy[key]}
                  maxLength={3000}
                  onChange={(e) => setCopy({ ...copy, [key]: e.target.value })}
                />
              </label>
            ),
          )}
          <label>
            <input
              type="checkbox"
              checked={compact}
              onChange={(e) => toggle(e.target.checked)}
            />
            {t("compact")}
          </label>
        </div>
        <div className="brandPreview" style={{ backgroundColor: color }}>
          <b>
            {icon} {name}
          </b>
          <h2>{headline || t("welcome")}</h2>
          <p>{headlineEn}</p>
          {Object.entries(copy).map(
            ([k, v]) =>
              v && (
                <div key={k}>
                  <b>{t(k === "notice" ? "noticeText" : k)}</b>
                  <p>{v}</p>
                </div>
              ),
          )}
        </div>
      </div>
      <div className="actions">
        <Button
          onClick={() =>
            ask({
              action: "branding",
              title: "applyBrand",
              data: {
                name,
                color,
                headline,
                headlineEn,
                icon,
                enabled: compact,
                kind: "site",
                ...copy,
              },
              fields: [pass],
            })
          }
        >
          {t("applyBrand")}
        </Button>
        {s.policySettings?.[0].rollback && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                action: "rollbackBrand",
                title: "rollbackBrand",
                fields: [pass],
                after: () => location.reload(),
              })
            }
          >
            {t("rollbackBrand")}
          </Button>
        )}
      </div>
    </Panel>
  );
}
