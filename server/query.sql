-- name: Identity :one
SELECT a.id, a.role, a.email, a.lang, a.suspended
FROM sessions s JOIN accounts a ON a.id=s.uid
WHERE s.digest=$1 AND s.area=$2 AND s.expires>now();

-- name: WriteAudit :exec
INSERT INTO audit(actor,action,target,trace) VALUES($1,$2,$3,$4);

-- name: ActivePlan :one
SELECT id,name,en,price,currency,months,quota,devices,speed,group_name,active,revision,addon
FROM plans WHERE id=$1 AND active FOR SHARE;

-- name: AccountNotice :exec
INSERT INTO events(uid,kind,message) VALUES($1,$2,$3);
