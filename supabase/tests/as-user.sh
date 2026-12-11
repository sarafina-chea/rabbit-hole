#!/bin/bash
# Test helper: runs SQL against the local test database as a given role and user.
# usage: run.sh ROLE SUB AAL "sql"   -> runs as that role with those JWT claims, prints result or ERROR
H=/var/lib/postgresql/rhtest; R=$1; SUB=$2; AAL=$3; shift 3
claims="{\"sub\":\"$SUB\",\"aal\":\"$AAL\",\"role\":\"$R\"}"; [ "$SUB" = "-" ] && claims='{}'
psql -h $H -p 54329 -U postgres -d rh -tAq -v ON_ERROR_STOP=1 2>&1 <<EOF | sed 's/^psql:<stdin>:[0-9]*: //'
begin; set local role $R; select set_config('request.jwt.claims', '$claims', true);
$*
commit;
EOF
