"""Exact two source-unit owner partitions; no SQL rewrite."""
from pathlib import Path
import sys, hashlib
STORAGE='20261108150149_build134_sermon_transcripts_and_temp_audio.sql'
AUTH='20261205151257_communication_email_consent_unsubscribe_foundation.sql'
BUCKET=b'INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)'
APP=b'CREATE TABLE IF NOT EXISTS sermon_transcripts ('
POLICY=b'DROP POLICY IF EXISTS "select_own_transcription_temp_objects" ON storage.objects;'
TRIGGER=b'create trigger communication_email_revoke_address after update of email,email_confirmed_at on auth.users for each row execute function private.communication_email_revoke_address();'
def split(root,out):
    out.mkdir(exist_ok=True)
    b=(root/STORAGE).read_bytes(); a=(root/AUTH).read_bytes()
    assert all(b.count(x)==1 for x in (BUCKET,APP,POLICY)) and a.count(TRIGGER)==1
    x,y,z=(b.index(t) for t in (BUCKET,APP,POLICY))
    assert x<y<z
    slices={'storage-bucket.sql':b[:y],'storage-app.sql':b[y:z],'storage-policies.sql':b[z:]}
    t=a.index(TRIGGER)
    slices.update({'auth-before.sql':a[:t],'auth-trigger.sql':a[t:t+len(TRIGGER)],'auth-after.sql':a[t+len(TRIGGER):]})
    assert b==b''.join(slices[k] for k in ('storage-bucket.sql','storage-app.sql','storage-policies.sql'))
    assert a==b''.join(slices[k] for k in ('auth-before.sql','auth-trigger.sql','auth-after.sql'))
    assert slices['storage-policies.sql'].count(b'ON storage.objects')==8
    for name,value in slices.items(): (out/name).write_bytes(value)
    print('PASS two exact source unit owner partitions; 8 policy statements, 1 Auth trigger, byte-identical reconstruction')
if __name__=='__main__': split(Path(sys.argv[1]),Path(sys.argv[2]))
