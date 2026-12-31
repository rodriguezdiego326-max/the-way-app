"""Credential-free Linux environment/locked RTC compatibility preflight.
No hosted service, user secret or live runner dispatch is used."""
import importlib.metadata as md
import os, platform, sys, subprocess
from pathlib import Path
from livekit import rtc
from live_supervisor import resolve_node
ROOT=Path(__file__).resolve().parent
def main():
    assert sys.version_info[:2]==(3,12)
    assert sys.platform=="linux" and platform.machine()=="x86_64"
    assert not os.environ.get("R8_EPHEMERAL_ENVELOPE")
    expected={"livekit":"1.4.0","numpy":"2.6.0","protobuf":"7.37.1","aiofiles":"25.1.0","types-protobuf":"7.37.0.20261227"}
    for name,version in expected.items():assert md.version(name)==version
    assert rtc.DisconnectReason.PARTICIPANT_REMOVED==4 and rtc.DisconnectReason.ROOM_DELETED==5
    node=resolve_node()
    script="""import c from '@sparticuz/chromium';import {readFileSync} from 'node:fs';
const ver=n=>JSON.parse(readFileSync('node_modules/'+n+'/package.json','utf8')).version;
if(ver('livekit-client')!=='2.26.3'||ver('playwright')!=='1.58.2'||ver('@sparticuz/chromium')!=='147.0.2'||await c.executablePath()!=='/tmp/chromium')process.exit(1);"""
    subprocess.run([node,"--input-type=module","-e",script],cwd=ROOT,check=True,timeout=30,
       env={"PATH":os.defpath,"LANG":"C.UTF-8"})
    assert Path("/tmp/chromium").is_file() and os.access("/tmp/chromium",os.X_OK)
    print("CREDENTIAL_FREE_PINNED_RTC_AND_CHROMIUM_PASS")
if __name__=="__main__":main()
