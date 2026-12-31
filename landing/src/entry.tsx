import { createRoot } from "react-dom/client";
import { Store } from "../../shared/site/Store";
import "./site.css";
const languages = document.documentElement.lang === "en-US";
const model = JSON.parse(document.getElementById("site-model")!.textContent!);
if (
  location.pathname === "/" &&
  /^#(portal|shop|devices|account|subscriptions|orders|notice|walletPage|reviews|supportPage|guide|rewards)$/.test(
    location.hash,
  )
)
  location.replace("/dashboard" + location.hash);
else
  createRoot(document.getElementById("store")!).render(
    <Store model={model} en={languages} path={location.pathname} />,
  );
