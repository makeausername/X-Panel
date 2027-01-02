package main

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"time"
)

// All destinations in local mode are simulated mailboxes. No outbound delivery.
// A transaction includes both the business change and the pending delivery.
func (r *request) enqueue(uid int64, kind, message string) {
	r.exec("insert into outbox(uid,kind,channel,lang,message) select a.id,$2,s.channels,a.lang,$3 from accounts a cross join settings s where a.id=$1", uid, kind, message)
}

var taskSQL = map[string]string{
	"watch":         "insert into incidents(uid,rule,reason) select uid,'usageRule',concat(units/100.0,' / ',quota,' MiB') from xp_meter cross join settings where units>=quota*threshold and not exists(select 1 from incidents i where i.uid=xp_meter.uid and i.rule='usageRule' and i.created>=xp_meter.cycle_start) on conflict do nothing",
	"delivery":      "update outbox set sent=now(),status='deliveredLocal',attempts=attempts+1 where id in(select id from outbox where status='pending' and attempts<5 order by id limit 100 for update skip locked)",
	"dailyReport":   "insert into outbox(uid,kind,channel,lang,message) select id,'dailyReport',channels,lang,coalesce((select string_agg(concat(currency,' ',amount),' / ') from (select currency,round(sum(amount)/100.0,2) amount from ledger where created>now()-interval '24 hours' and kind in ('payment','refund','extra','reverse') group by currency) x),'0') from accounts cross join (select channels from settings) s where role='owner' and not suspended",
	"weeklyReport":  "insert into outbox(uid,kind,channel,lang,message) select id,'weeklyReport',channels,lang,coalesce((select string_agg(concat(currency,' ',amount),' / ') from (select currency,round(sum(amount)/100.0,2) amount from ledger where created>now()-interval '7 days' and kind in ('payment','refund','extra','reverse') group by currency) x),'0') from accounts cross join (select channels from settings) s where role='owner' and not suspended",
	"monthlyReport": "insert into outbox(uid,kind,channel,lang,message) select id,'monthlyReport',channels,lang,coalesce((select string_agg(concat(currency,' ',amount),' / ') from (select currency,round(sum(amount)/100.0,2) amount from ledger where created>now()-interval '30 days' and kind in ('payment','refund','extra','reverse') group by currency) x),'0') from accounts cross join (select channels from settings) s where role='owner' and not suspended",
	"cleanup":       "delete from outbox where sent<now()-interval '30 days'",
	"remind":        "insert into outbox(uid,kind,channel,lang,message) select a.id,'lowQuota',s.channels,a.lang,concat(round(x.units/100.0,4),' / ',x.quota,' MiB') from accounts a join xp_meter x on x.uid=a.id cross join settings s where not a.suspended and x.units>=x.quota*s.threshold and not exists(select 1 from outbox o where o.uid=a.id and o.kind='lowQuota' and o.created>=x.cycle_start)",
}

func runTask(ctx context.Context, tx *sql.Tx, name string, manual bool) (int64, error) {
	var locked string
	err := tx.QueryRowContext(ctx, "select name from tasks where name=$1 and ($2 or (enabled and due<=now())) for update skip locked", name, manual).Scan(&locked)
	if err != nil {
		return 0, err
	}
	result, err := tx.ExecContext(ctx, taskSQL[name])
	if err != nil {
		return 0, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	_, err = tx.ExecContext(ctx, "update tasks set last_run=now(),runs=runs+1,due=now()+minutes*interval '1 minute',status='done',affected=$2,failures=0 where name=$1", name, n)
	return n, err
}
func (a *app) jobs(ctx context.Context) {
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		// Only open write transactions for due jobs. runTask rechecks under lock.
		scanCtx, stop := context.WithTimeout(ctx, 2*time.Second)
		rows, err := a.db.QueryContext(scanCtx, "select name from tasks where enabled and due<=now() order by due,name")
		if err != nil {
			stop()
			if ctx.Err() == nil {
				log.Print("task scan unavailable")
			}
			continue
		}
		var due []string
		for rows.Next() {
			var name string
			if err = rows.Scan(&name); err != nil {
				break
			}
			if _, ok := taskSQL[name]; ok {
				due = append(due, name)
			}
		}
		rows.Close()
		stop()
		if err != nil || rows.Err() != nil {
			log.Print("task scan incomplete")
			continue
		}
		for _, name := range due {
			c, cancel := context.WithTimeout(ctx, 6*time.Second)
			tx, err := a.db.BeginTx(c, nil)
			if err == nil {
				_, err = runTask(c, tx, name, false)
				if err != nil {
					_ = tx.Rollback()
				} else {
					err = tx.Commit()
				}
			}
			cancel()
			if err != nil && !errors.Is(err, sql.ErrNoRows) && ctx.Err() == nil {
				log.Printf("task %s %T", name, err)
				c, end := context.WithTimeout(ctx, 2*time.Second)
				_, e := a.db.ExecContext(c, "update tasks set status='failed',last_run=now(),failures=failures+1,enabled=failures<4,due=now()+interval '1 minute' where name=$1 and due<=now()", name)
				end()
				if e != nil {
					log.Print("task state unavailable")
				}
			}
		}
	}
}
