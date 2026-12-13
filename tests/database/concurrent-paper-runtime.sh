#!/usr/bin/env bash
# Runs only against the isolated CI database.
set -euo pipefail
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
owner="$(psql -X -Atq -v ON_ERROR_STOP=1 -c "insert into auth.users(id) values(gen_random_uuid()) returning id")"
IFS='|' read -r account stamp < <(psql -X -Atq -v ON_ERROR_STOP=1 -c "select id,updated_at from public.paper_accounts where owner_id='$owner'")
orderid="$(psql -X -Atq -c 'select gen_random_uuid()')"
fill(){
 psql -X -Atq -v ON_ERROR_STOP=1 -v owner="$owner" -v account="$account" -v stamp="$stamp" -v oid="$orderid" <<'SQL'
begin;
select public.record_paper_fill(:'owner'::uuid,jsonb_build_object('id',:'oid','accountId',:'account','clientOrderId','parallel-fill','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',2,'averageFillPrice',100,'stopLoss',95,'targetPrice',110),1,:'stamp'::timestamptz);
select pg_sleep(1);
commit;
SQL
}
fill >"$tmp/fill-a" 2>&1 & a=$!
fill >"$tmp/fill-b" 2>&1 & b=$!
sa=0; sb=0; wait "$a" || sa=$?; wait "$b" || sb=$?
if { [[ "$sa" -eq 0 ]] && [[ "$sb" -eq 0 ]]; } || { [[ "$sa" -ne 0 ]] && [[ "$sb" -ne 0 ]]; }; then
 cat "$tmp/fill-a" "$tmp/fill-b"; echo "Expected exactly one concurrent fill"; exit 1
fi
result="$(psql -X -Atq -v ON_ERROR_STOP=1 -c "select count(*)=1 and (select cash_balance from public.paper_accounts where id='$account')=999799 from public.paper_orders where account_id='$account'")"
[[ "$result" = t ]] || { echo 'Concurrent fill ledger mismatch'; exit 1; }
sid="$(psql -X -Atq -v ON_ERROR_STOP=1 -c "insert into public.strategies(owner_id,name,status,definition) values('$owner','Parallel','paper-ready','{}') returning id")"
did="$(psql -X -Atq -v ON_ERROR_STOP=1 -c "insert into public.algo_deployments(owner_id,name,strategy_id,mode,market,symbol,capital,status) values('$owner','Parallel','$sid','paper','crypto','BTC/USDT',1000,'active') returning id")"
claim(){
 psql -X -Atq -v ON_ERROR_STOP=1 -v owner="$owner" -v did="$did" <<'SQL'
begin;
select count(*) from public.claim_strategy_signal(:'owner'::uuid,:'did'::uuid);
select pg_sleep(1);
commit;
SQL
}
claim >"$tmp/claim-a" & a=$!
claim >"$tmp/claim-b" & b=$!
wait "$a"; wait "$b"
ca="$(head -n1 "$tmp/claim-a")"; cb="$(head -n1 "$tmp/claim-b")"
[[ "$ca:$cb" = "1:0" || "$ca:$cb" = "0:1" ]] || { cat "$tmp/claim-a" "$tmp/claim-b"; echo 'Duplicate concurrent lease'; exit 1; }
echo 'Parallel database sessions: exactly one fill and one claim succeeded.'
