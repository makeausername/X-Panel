export type Pair = { zh: string; en: string };
export type Story = { title: Pair; text: Pair };
export type Theme = "aurora" | "minimal" | "enterprise";
export interface Design {
  schema: number;
  theme: Theme;
  target: string;
  enabled: boolean;
  name: string;
  logo: string;
  cover: string;
  share: string;
  color: string;
  domain: string;
  portal: string;
  email: string;
  telegram: string;
  chat: string;
  map: boolean;
  featured: number;
  order: number[];
  layout: string[];
  hidden: string[];
  copy: Record<string, Pair>;
  features: Story[];
  questions: Story[];
  custom: Story[];
}
export type Product = {
  id: number;
  revision: number;
  name: string;
  en: string;
  price: number;
  currency: string;
  trial: boolean;
  sold: boolean;
  category: string;
  category_en: string;
  per_user: number;
  devices: number;
  quota: number;
  speed: number;
  months: number;
  product?: string;
  reset_day?: number;
  grid?: string;
};
type Article = {
  name: string;
  en: string;
  body: string;
  body_en: string;
  id: number;
};
export type SiteModel = {
  integration?: boolean;
  design: Design;
  base: {
    name: string;
    registration: boolean;
    payments: boolean;
    notice: string;
    notice_en: string;
    policy: string;
    policy_en: string;
    icon?: string;
  }[];
  plans?: Product[];
  clients?: (Article & {
    version: string;
    platform: string;
    link: string;
    checksum: string;
  })[];
  articles?: Article[];
  regions?: { region: string }[];
  health?: { state: string }[];
};
export type StudioState = {
  revision: number;
  history: { id: number; created: string; theme: string; actor: number }[];
  defaults: Design;
  model: SiteModel;
};
export function arranged(d: Design, plans: Product[] = []) {
  const index = (id: number) =>
    d.order.includes(id) ? d.order.indexOf(id) : 1000;
  return [...plans].sort((a, b) => index(a.id) - index(b.id));
}
export function platform() {
  const ua = navigator.userAgent;
  return /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac/.test(ua)
        ? "macOS"
        : /Linux/.test(ua)
          ? "Linux"
          : "Windows";
}
