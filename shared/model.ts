export interface Account {
  closure_requested: boolean;
  id: number;
  email: string;
  role: string;
  tag: string;
  suspended: boolean;
  lang: string;
  zone: string;
  marketing: boolean;
  mfa: boolean;
  created: string;
}
export interface Plan {
  addon: boolean;
  id: number;
  name: string;
  en: string;
  price: number;
  currency: string;
  months: number;
  quota: number;
  devices: number;
  speed: number;
  group_name: string;
  active: boolean;
  revision: number;
}
export interface Order {
  kind: string;
  id: number;
  uid: number;
  snapshot: Plan;
  currency: string;
  amount: number;
  status: string;
  created: string;
  paid_at: string;
  coupon: string;
}
export interface Service {
  anchor_day: number;
  oid: number;
  uid: number;
  name: string;
  en: string;
  plan: number;
  ends: string;
  starts: string;
  paid_until: string;
  cycle_start: string;
  used: number;
  quota: number;
  devices: number;
  speed: number;
  group_name: string;
}
export interface NodeInfo {
  id: number;
  name: string;
  group_name: string;
  maintenance: boolean;
  revoked: boolean;
  fresh: boolean;
  observed: boolean;
  reachable: boolean;
  running: boolean;
  applied: number;
  revision: number;
  heartbeat: string;
  checked: string;
  mib: number;
  pending: number;
  enrolled: boolean;
}
export interface Ticket {
  id: number;
  uid: number;
  subject: string;
  status: string;
  updated: string;
  replies: {
    id: number;
    role: string;
    attachment: string;
    internal: boolean;
    body: string;
    created: string;
  }[];
}
export interface State {
  grant?: { instance: string; status: string; expires: number };
  backup?: { state: string; at: string };
  setup: boolean;
  time: string;
  me?: Account[];
  settings: {
    policy: string;
    policy_en: string;
    name: string;
    color: string;
    timezone: string;
    contact: string;
    notice: string;
    notice_en: string;
    guide: string;
    guide_en: string;
    link: string;
    registration: boolean;
    payments: boolean;
  }[];
  plans: Plan[];
  orders?: Order[];
  services?: Service[];
  tickets?: Ticket[];
  accounts?: Account[];
  staff?: Account[];
  nodes?: NodeInfo[];
  customers?: number;
  articles?: {
    id: number;
    name: string;
    en: string;
    body: string;
    body_en: string;
    active: boolean;
  }[];
  trends?: {
    node: number;
    day: string;
    samples: number;
    online: number;
    reachable: number;
    observed: number;
  }[];
  alerts?: { node: number; created: string; resolved: string }[];
  sessions?: {
    sid: number;
    created: string;
    expires: string;
    current: boolean;
  }[];
  events?: { id: number; kind: string; message: string; created: string }[];
  ledger?: {
    uid: number;
    oid: number;
    kind: string;
    amount: number;
    currency: string;
    note: string;
    created: string;
  }[];
  wallet?: { currency: string; balance: number }[];
  periods?: { oid: number; starts: string; ends: string; revoked: boolean }[];
  history?: { day: string; mib: number }[];
  devices?: { id: number; label: string; created: string }[];
  invites?: number;
  payments?: {
    reference: string;
    oid: number;
    amount: number;
    currency: string;
    status: string;
    created: string;
  }[];
  revenue?: { total: number; currency: string }[];
  daily?: { day: string; total: number; currency: string }[];
  coupons?: {
    code: string;
    remaining: number;
    renewal: boolean;
    discount: number;
    active: boolean;
    expires: string;
  }[];
  audit?: {
    id: number;
    actor: number;
    action: string;
    target: string;
    trace: string;
    created: string;
  }[];
  system?: { license: string; dbversion: string; bytes: number }[];
}
export type Body = Record<string, string | number | boolean>;
export type Result = {
  secret?: string;
  count?: number;
  id?: number;
  status?: string;
};
export type Field = [
  string,
  string,
  (string | number | boolean)?,
  (string | string[])?,
];
export type Command = {
  title: string;
  action: string;
  hint?: string;
  fields?: Field[];
  data?: Body;
  after?: (v: Result) => void;
};
export interface PageProps {
  s: State;
  go: (page: string) => void;
  page: string;
  ask: (v: Command) => void;
}
