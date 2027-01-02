export interface Account {
  segment: string;
  read_until: number;
  notice_read: number;
  closure_requested: boolean;
  id: number;
  email: string;
  role: string;
  tag: string;
  suspended: boolean;
  subscription_paused?: boolean;
  sub_limited?: string;
  lang: string;
  zone: string;
  marketing: boolean;
  mfa: boolean;
  created: string;
}
export interface Plan {
  grid?: string;
  product?: string;
  ip_cap?: number;
  connection_cap?: number;
  bind_hwid?: boolean;
  shared_speed?: boolean;
  reset_day?: number;
  upgrade_credit?: number;
  before_coupon?: number;
  category: string;
  category_en: string;
  segment: string;
  stock: number;
  per_user: number;
  rank: number;
  trial: boolean;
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
  level?: number;
  active: boolean;
  revision: number;
}
export interface Order {
  part_paid: number;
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
  effective?: Plan;
  billed?: number;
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
  level?: number;
}
export interface NodeInfo {
  region: string;
  carrier: string;
  rate: number;
  capacity: number;
  priority: number;
  cost: number;
  raw_mib: number;
  build: string;
  port: number;
  retired_at: string | null;
  memory: number;
  disk_free: number;
  cpu_ms: number;
  backlog: number;
  latency: number | null;
  recent: number;
  probe_source: string;
  id: number;
  name: string;
  group_name: string;
  level?: number;
  shared_groups: string;
  min_level: number;
  all_groups: boolean;
  native_ready: boolean;
  native_count?: number;
  native_overflow?: boolean;
  display_name: string;
  display_en: string;
  reset_day: number;
  xray_ready: boolean;
  box_ready: boolean;
  connections: number | null;
  native_enabled: boolean;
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
  assignee: number | null;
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
export interface Asset {
  id: number;
  kind: string;
  platform: string;
  name: string;
  en: string;
  link: string;
  checksum: string;
  version: string;
  body: string;
  body_en: string;
  active: boolean;
}
export interface State {
  page?: number;
  cleanupCount?: number;
  refunds?: {
    oid: number;
    uid: number;
    reason: string;
    status: string;
    decision: string;
    created: string;
  }[];
  cards?: {
    id: number;
    uid: number | null;
    disabled: boolean;
    amount: number;
    currency: string;
    expires: string;
  }[];
  receipts?: {
    oid: number;
    amount: number;
    currency: string;
    reference: string;
    status: string;
    created: string;
  }[];
  sales?: {
    plan: number;
    currency: string;
    sold: number;
    total: number;
    buyers: number;
  }[];
  growth?: { day: string; joined: number; paused: number }[];
  incidents?: {
    id: number;
    uid: number;
    rule: string;
    reason: string;
    status: string;
    appeal: string;
    decision: string;
    updated: string;
  }[];
  activity?: {
    streams: number;
    accounts: number;
    profiles: number;
    sources: number;
  }[];
  rollups?: {
    dimension: string;
    bucket: string;
    bytes: number;
    billed: number;
    uploaded: number;
    downloaded: number;
    batches: number;
  }[];
  lifecycle?: { id: number; expired: string }[];
  unconfirmed?: {
    node: number;
    batch: string;
    device: number;
    uid: number;
    rate: number;
    claimed: string;
    octets: number;
    transport: string;
    direction: string;
    reviewer: number | null;
    review_note: string;
    delivered: number | null;
  }[];
  traffic?: {
    day: string;
    node: number;
    uploaded: number;
    downloaded: number;
    billed: number;
    raw_mib: number;
    batches: number;
  }[];
  usage?: {
    device?: number;
    direction?: string;
    node: number;
    uid: number;
    source: string;
    raw_mib: number;
    mib: number;
    rate: number;
    happened: string;
    created: string;
  }[];
  logins?: { uid: number; created: string }[];
  accesses?: {
    id: number;
    uid: number;
    node: number;
    kind: string;
    created: string;
  }[];
  online?: { node: number; uid: number; device: number; seen: string }[];
  locations?: {
    latency?: number;
    probe_source?: string;
    stream?: boolean;
    multi?: boolean;
    native_enabled?: boolean;
    display_name: string;
    display_en: string;
    xray_ready: boolean;
    box_ready: boolean;
    available: boolean;
    id: number;
    name: string;
    region: string;
    carrier: string;
    rate: number;
    maintenance: boolean;
    fresh: boolean;
    observed: boolean;
    synced: boolean;
    checked: string | null;
    reachable: boolean | null;
  }[];
  assets: Asset[];
  agents?: { id: number; email: string }[];
  policySettings?: {
    gateway: string;
    mailer: string;
    threshold: number;
    bonus: number;
    reward: number;
    first_only: boolean;
    reward_days: number;
    signup_group: string;
    signup_invite: boolean;
    channels: string;
    rollback: boolean;
  }[];
  tasks?: {
    name: string;
    minutes: number;
    last_run: string | null;
    due: string;
    status: string;
    runs: number;
    failures: number;
    affected: number;
    enabled: boolean;
  }[];
  outbox?: {
    id: number;
    uid: number;
    kind: string;
    channel: string;
    lang: string;
    message: string;
    attempts: number;
    status: string;
    created: string;
  }[];

  grant?: { instance: string; status: string; expires: number };
  backup?: { state: string; at: string };
  integration?: boolean;
  siteURL?: string;
  walletSales?: { total: number; currency: string }[];
  edgeHost?: string;
  edgeHosts?: string[];
  setup: boolean;
  time: string;
  me?: Account[];
  settings: {
    invite_limit: number;
    invite_days: number;
    refresh_hours: number;
    profile_mode: string;
    notice_version: number;
    branding: {
      headline?: string;
      headline_en?: string;
      icon?: string;
      compact?: boolean;
    };
    bonus: number;
    reward: number;
    first_only: boolean;
    reward_days: number;
    signup_invite: boolean;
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
  devices?: {
    id: number;
    label: string;
    created: string;
    issued?: string;
    linked: boolean;
    reusable?: boolean;
    sub_primary?: boolean;
    bound?: boolean;
    client_family?: string;
    sub_last?: string;
    sub_limited?: string;
    subscribed?: boolean;
  }[];
  inviteCode?: string;
  invitation?: { used: number; until_date: string | null; active: boolean }[];
  conversions?: number;
  referralDays?: { day: string; joined: number; converted: number }[];
  rewardTotals?: { currency: string; total: number }[];
  dayCredits?: { total: number; redeemed: boolean }[];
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
    result: string;
    action: string;
    target: string;
    trace: string;
    created: string;
  }[];
  system?: { license: string; dbversion: string; bytes: number }[];
}
export type Body = Record<string, string | number | boolean>;
export type Result = {
  actor?: number;
  qr?: string;
  ready?: boolean;
  ttl?: number;
  amount?: number;
  credit?: number;
  url?: string;
  nodes?: { id: number; name: string; endpoint: string; stream?: boolean }[];
  endpoint?: string;
  token?: string;
  device?: number;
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
