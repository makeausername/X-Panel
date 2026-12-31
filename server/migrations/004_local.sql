-- Additive changes for local 0.2. Existing users, MFA, services and ledger stay in place.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS segment text NOT NULL DEFAULT 'default';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS read_until bigint NOT NULL DEFAULT 0;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS assignee bigint REFERENCES accounts;
ALTER TABLE audit ADD COLUMN IF NOT EXISTS result text NOT NULL DEFAULT 'ok';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS reward int NOT NULL DEFAULT 5;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS bonus int NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS signup_group text NOT NULL DEFAULT 'default';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS threshold int NOT NULL DEFAULT 90;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS branding jsonb NOT NULL DEFAULT '{}';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS previous_brand jsonb;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS signup_invite boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS channels text NOT NULL DEFAULT 'mail';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS category_en text NOT NULL DEFAULT '';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS rank int NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS segment text NOT NULL DEFAULT '';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS stock int NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS per_user int NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS trial boolean NOT NULL DEFAULT false;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS carrier text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS priority int NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS rate int NOT NULL DEFAULT 100 CHECK (rate BETWEEN 1 AND 10000);
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS cost bigint NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS capacity bigint NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS retired_at timestamptz;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS build text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS port integer NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS latency integer;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS memory bigint NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS backlog integer NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS probe_source text NOT NULL DEFAULT '';
ALTER TABLE usage_batches ADD COLUMN IF NOT EXISTS raw_mib bigint;
ALTER TABLE usage_batches ADD COLUMN IF NOT EXISTS rate integer NOT NULL DEFAULT 100;
ALTER TABLE usage_batches ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'sample';
CREATE TABLE IF NOT EXISTS wallet_ops(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,uid bigint REFERENCES accounts NOT NULL,
 reference text UNIQUE NOT NULL,amount bigint NOT NULL,currency text NOT NULL,kind text NOT NULL,created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS gift_cards(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,digest text UNIQUE NOT NULL,amount bigint NOT NULL CHECK(amount>0),
 currency text NOT NULL,expires timestamptz NOT NULL,disabled boolean NOT NULL DEFAULT false,
 uid bigint REFERENCES accounts,redeemed timestamptz,created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS refund_cases(
 oid bigint PRIMARY KEY REFERENCES orders,uid bigint NOT NULL REFERENCES accounts,reason text NOT NULL,status text NOT NULL DEFAULT 'pending',
 decision text NOT NULL DEFAULT '',created timestamptz DEFAULT now(),resolved timestamptz);
CREATE TABLE IF NOT EXISTS receipts(
 reference text PRIMARY KEY,oid bigint NOT NULL REFERENCES orders,status text NOT NULL,amount bigint NOT NULL,currency text NOT NULL,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS transfers(
 token_hash text PRIMARY KEY,batch text UNIQUE NOT NULL,node bigint REFERENCES nodes,uid bigint REFERENCES accounts,
 device bigint NOT NULL,rate int NOT NULL,mib bigint NOT NULL,created timestamptz DEFAULT now(),expires timestamptz NOT NULL,
 completed timestamptz,claimed timestamptz);
CREATE TABLE IF NOT EXISTS accesses(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,uid bigint REFERENCES accounts,node bigint REFERENCES nodes,kind text NOT NULL,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS incidents(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,uid bigint REFERENCES accounts,reason text NOT NULL,rule text NOT NULL,appeal text NOT NULL DEFAULT '',
 decision text NOT NULL DEFAULT '',status text NOT NULL DEFAULT 'open',created timestamptz DEFAULT now(),updated timestamptz DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS active_incident ON incidents(uid,rule) WHERE status in ('open','appealed','restricted');
CREATE TABLE IF NOT EXISTS tasks(
 name text PRIMARY KEY,minutes int NOT NULL CHECK(minutes>0),due timestamptz NOT NULL DEFAULT now(),last_run timestamptz,
 status text NOT NULL DEFAULT 'pending',runs bigint NOT NULL DEFAULT 0,failures int NOT NULL DEFAULT 0,affected int NOT NULL DEFAULT 0,
 enabled boolean NOT NULL DEFAULT true);
INSERT INTO tasks(name,minutes) VALUES('watch',1),('delivery',1),('dailyReport',1440),('cleanup',1440),('remind',60) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS outbox(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,uid bigint REFERENCES accounts,kind text NOT NULL,channel text NOT NULL,lang text NOT NULL,
 message text NOT NULL,status text NOT NULL DEFAULT 'pending',attempts int NOT NULL DEFAULT 0,created timestamptz DEFAULT now(),sent timestamptz);
CREATE TABLE IF NOT EXISTS assets(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,kind text NOT NULL,name text NOT NULL,en text NOT NULL,
 platform text NOT NULL,version text NOT NULL,link text NOT NULL,checksum text NOT NULL,body text NOT NULL,body_en text NOT NULL,
 active boolean DEFAULT true,created timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS outbox_ready ON outbox(id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS transfer_usage ON transfers(node,uid,expires) WHERE completed IS NULL;
CREATE INDEX IF NOT EXISTS recent_activity ON accesses(uid,created DESC);
CREATE INDEX IF NOT EXISTS user_orders ON orders(uid,id DESC);
CREATE INDEX IF NOT EXISTS plan_stock ON orders(plan,uid) WHERE status IN ('pending','processing','paid');
CREATE INDEX IF NOT EXISTS events_uid ON events(uid,id DESC);
CREATE INDEX IF NOT EXISTS ticket_uid ON tickets(uid,updated DESC);
CREATE INDEX IF NOT EXISTS ledger_balance ON ledger(uid,currency);
CREATE INDEX IF NOT EXISTS directory ON accounts(role,id DESC);
CREATE INDEX IF NOT EXISTS receipt_lookup ON receipts(oid);
CREATE INDEX IF NOT EXISTS ticket_replies ON replies(ticket,id);
CREATE INDEX IF NOT EXISTS usage_node ON usage_batches(node,happened);
CREATE INDEX IF NOT EXISTS incident_user ON incidents(uid,id DESC);
