#!/usr/bin/env python3
"""Generate the default suspense cue played when a draw starts."""

from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np

SR = 22050
DURATION = 2.6
N = int(SR * DURATION)
rng = np.random.default_rng(20261222)
time = np.arange(N) / SR
left = np.zeros(N)
right = np.zeros(N)


def add(signal: np.ndarray, start: float, pan: float = 0.0, gain: float = 1.0) -> None:
    index = int(start * SR)
    if index >= N:
        return
    signal = signal[: N - index]
    if not len(signal):
        return
    pan = float(np.clip(pan, -1, 1))
    left[index:index + len(signal)] += signal * math.sqrt((1 - pan) / 2) * gain
    right[index:index + len(signal)] += signal * math.sqrt((1 + pan) / 2) * gain


# Rising sine + shimmering noise.
freq = 180 + 860 * (time / DURATION) ** 1.75
phase = 2 * np.pi * np.cumsum(freq) / SR
env = np.clip(time / 0.7, 0, 1) ** 1.7 * np.clip((DURATION - time) / 1.25, 0, 1)
riser = (np.sin(phase) * 0.12 + np.sin(phase * 1.5) * 0.035) * env

noise = rng.normal(0, 1, N)
smooth = np.convolve(noise, np.ones(13) / 13, mode="same")
air = (noise - smooth) * env * 0.07
add(riser + air, 0, 0, 0.8)
add(np.roll(riser, int(0.013 * SR)), 0, -0.45, 0.45)

# A soft late impact to hand over to the rolling names.
impact_t = np.arange(int(0.55 * SR)) / SR
impact_freq = 140 * np.exp(-impact_t * 8) + 45
impact = np.sin(2 * np.pi * np.cumsum(impact_freq) / SR) * np.exp(-impact_t * 9) * 0.17
add(impact, 1.7, 0.0, 0.9)

# High sparkle near the end.
for index in range(4):
    at = 1.5 + index * 0.18
    freq_note = [880, 1046.5, 1318.5, 1568][index]
    sparkle_t = np.arange(int(0.7 * SR)) / SR
    sparkle = np.sin(2 * np.pi * freq_note * sparkle_t) * np.exp(-sparkle_t / 0.28) * 0.038
    add(sparkle, at, -0.5 + index * 0.34, 0.9)

# Fade out cleanly.
fade_len = int(0.35 * SR)
fade = np.linspace(1, 0, fade_len)
left[-fade_len:] *= fade
right[-fade_len:] *= fade
left[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))
right[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))
peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-9)
left *= 0.8 / peak
right *= 0.8 / peak
stereo = np.stack([left, right], axis=1)
pcm = np.clip(stereo * 32767, -32768, 32767).astype(np.int16)
out = Path(__file__).resolve().parent.parent / "public" / "assets" / "draw-cue.wav"
with wave.open(str(out), "wb") as handle:
    handle.setnchannels(2)
    handle.setsampwidth(2)
    handle.setframerate(SR)
    handle.writeframes(pcm.tobytes())
print(f"Wrote {out} ({out.stat().st_size / 1024:.0f} KB, {DURATION}s)")