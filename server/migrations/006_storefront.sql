CREATE TABLE IF NOT EXISTS storefront (
 id bigint PRIMARY KEY CHECK(id>0), actor bigint NOT NULL REFERENCES accounts(id),
 design jsonb NOT NULL, published boolean NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS storefront_publication ON storefront(id DESC) WHERE published;
