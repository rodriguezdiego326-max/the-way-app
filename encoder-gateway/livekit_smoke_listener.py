"""Read only synthetic test audio. No recording or media output."""
import asyncio
import os
from livekit import rtc

async def main():
    room = rtc.Room()
    done = asyncio.Event()
    count = 0
    tasks = set()

    @room.on("track_subscribed")
    def subscribed(track, publication, participant):
        if participant.identity != os.environ["PROBE_IDENTITY"] or track.kind != rtc.TrackKind.KIND_AUDIO:
            return
        async def consume():
            nonlocal count
            stream=rtc.AudioStream(track,sample_rate=48000,num_channels=1)
            try:
                async for event in stream:
                    if max((abs(int(v)) for v in event.frame.data),default=0)>100:
                        count+=1
                    if count>=10:
                        done.set()
                        break
            finally:
                await stream.aclose()
        task=asyncio.create_task(consume())
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    try:
        await asyncio.wait_for(room.connect(os.environ["LIVEKIT_URL"],os.environ["PROBE_TOKEN"]),timeout=10)
        await asyncio.wait_for(done.wait(),timeout=15)
    finally:
        await room.disconnect()
        for task in list(tasks):
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks,return_exceptions=True)
    if count<10:
        raise RuntimeError("fixture_audio_missing")

asyncio.run(main())
