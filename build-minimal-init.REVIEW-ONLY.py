"""Review-only disposable image initializer; never use against a deployed database."""
from pathlib import Path
import hashlib,re,sys
fixture=Path(sys.argv[1]).resolve()
dest=Path(sys.argv[2]).resolve()
expected={
 'vendor/schema.sql':'3a9f39fb79d67d4fb2f5e54638dca1d06894a3e1a57419bc188e4ee09c72556f',
 'vendor/_supabase.sql':'ced0d2dd073c86f402e409ff540ecda07455997e6a0a1e8a738c154c6b962a20',
 'vendor/webhook.sql':'aa956b7b1f205284a524882fe0d580c72d86374aea9c9c2e93ac398df5e07d0b'}
inputs={}
for f,sha in expected.items():
 b=(fixture/f).read_bytes()
 assert hashlib.sha256(b).hexdigest()==sha, f
 inputs[f]=b
assert re.search(rb'CREATE EXTENSION IF NOT EXISTS pg_net',inputs['vendor/webhook.sql'],re.I)
# Do not install and then drop a network extension; exclude optional webhook
# initializer completely from this synthetic no-webhook service test.
sql=inputs['vendor/schema.sql']+b'\n'+inputs['vendor/_supabase.sql']+b'\n'
assert not re.search(rb'\b(pg_net|pg_cron|postgres_fdw|dblink|supabase_functions|http_post|http_get)\b',sql,re.I)
assert not dest.exists()
dest.write_bytes(sql)
print('PASS exact vendor hashes; minimal fixture bootstrap excludes entire optional outbound webhook initializer')
