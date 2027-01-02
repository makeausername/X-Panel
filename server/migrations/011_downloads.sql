-- A nonce alone cannot restore a client credential.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS feed_nonce text CHECK(feed_nonce IS NULL OR length(feed_nonce)=64);
CREATE INDEX IF NOT EXISTS paid_subscriptions ON orders(uid) WHERE kind='subscription' AND status='paid' AND amount>0;
