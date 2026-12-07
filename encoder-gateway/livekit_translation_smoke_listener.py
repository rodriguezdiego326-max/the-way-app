"""Observe only synthetic fixture speech and interpreter output; never log text or PCM."""
import asyncio
import os
import re
from livekit import rtc

async def main():
    room=rtc.Room()
    done=asyncio.Event()
    tasks=set()
    source=os.environ["PROBE_IDENTITY"]
    audio={"source":0,"agent":0}
    captions={"source":False,"agent":False}
    spanish=False

    def role(identity):
        if identity==source:
            return "source"
        if identity.startswith("agent-"):
            return "agent"
        return None

    def check():
        if min(audio.values())>=10 and all(captions.values()) and spanish:
            done.set()

    def start(coro):
        task=asyncio.create_task(coro)
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    @room.on("track_subscribed")
    def subscribed(track,publication,participant):
        kind=role(participant.identity)
        if kind is None or track.kind!=rtc.TrackKind.KIND_AUDIO:
            return
        async def consume():
            stream=rtc.AudioStream(track,sample_rate=48000,num_channels=1)
            try:
                async for event in stream:
                    if max((abs(int(v)) for v in event.frame.data),default=0)>100:
                        audio[kind]+=1
                        check()
                    if audio[kind]>=10:
                        return
            finally:
                await stream.aclose()
        start(consume())

    def transcription(reader,identity):
        kind=role(identity)
        async def consume():
            nonlocal spanish
            try:
                text=await reader.read_all()
                attrs=reader.info.attributes
                if kind is None or not attrs.get("lk.transcribed_track_id") or attrs.get("lk.transcription_final")!="true" or not text.strip():
                    return
                captions[kind]=True
                if kind=="agent" and re.search(r"\b(señor|pastor|gracias|misericordia|amor)\b",text,re.I):
                    spanish=True
                check()
            except Exception:
                pass
        start(consume())

    room.register_text_stream_handler("lk.transcription",transcription)
    try:
        await asyncio.wait_for(room.connect(os.environ["LIVEKIT_URL"],os.environ["PROBE_TOKEN"]),timeout=10)
        try:
            await asyncio.wait_for(done.wait(),timeout=65)
        except asyncio.TimeoutError:
            pass
    finally:
        await room.disconnect()
        remaining=list(tasks)
        for task in remaining:
            task.cancel()
        if remaining:
            await asyncio.gather(*remaining,return_exceptions=True)

    if audio["source"]>=10: print("PASS: synthetic source audio received")
    if audio["agent"]>=10: print("PASS: translated agent audio received")
    if captions["source"]: print("PASS: original caption stream received")
    if captions["agent"]: print("PASS: translated caption stream received")
    if spanish: print("PASS: Spanish fixture vocabulary detected")
    if not done.is_set():
        print("FAIL: translation output incomplete")
        raise SystemExit(1)

asyncio.run(main())
