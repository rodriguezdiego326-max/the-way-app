"""Create an original bounded deterministic waveform; no mic, provider or network."""
import math
import struct
import sys
import wave
from pathlib import Path

def generate(path):
    sample_rate = 16000
    frames = 3 * sample_rate
    with wave.open(str(path), "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(sample_rate)
        audio.writeframes(b"".join(struct.pack("<h", round(4000 * math.sin(2 * math.pi * 440 * n / sample_rate))) for n in range(frames)))
    return frames

if __name__ == "__main__":
    generate(Path(sys.argv[1]))
