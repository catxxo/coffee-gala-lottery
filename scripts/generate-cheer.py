#!/usr/bin/env python3
"""Generate a short applause + chime celebration sound for winner reveals."""

from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np

SR = 22050
DURATION = 5.4
N = int(SR * DURATION)
rng = np.random.default_rng(20261221)
time = np.arange(N) / SR

left = np.zeros(N, dtype=np.float64)
right = np.zeros(N, dtype=np.float64)


def add(signal: np.ndarray, start: float, pan: float = 0.0, gain: float = 1.0) -> None:
    index = int(start * SR)
    if index >= N:
        return
    signal = signal[: N - index]
    if not len(signal):
        return
    pan = float(np.clip(pan, -1.0, 1.0))
    left[index:index + len(signal)] += signal * math.sqrt((1 - pan) / 2) * gain
    right[index:index + len(signal)] += signal * math.sqrt((1 + pan) / 2) * gain


def clap(duration: float = 0.075) -> np.ndarray:
    length = int(duration * SR)
    t = np.arange(length) / SR
    noise = rng.normal(0, 1, length)
    # Smoothed high-frequency noise, sharp attack and quick decay.
    kernel = np.ones(10) / 10
    body = np.convolve(noise, kernel, mode="same")
    hp = noise - body * 0.8
    envelope = np.exp(-t / 0.018) * np.clip(t / 0.0015, 0, 1)
    return hp * envelope


def cheer_noise(duration: float = 4.2) -> np.ndarray:
    length = int(duration * SR)
    t = np.arange(length) / SR
    raw = rng.normal(0, 1, length)
    kernel = np.ones(45) / 45
    smooth = np.convolve(raw, kernel, mode="same")
    high = raw - smooth
    body = smooth * 0.55 + high * 0.22
    attack = np.clip(t / 0.45, 0, 1)
    release = np.clip((duration - t) / 1.1, 0, 1)
    envelope = attack * release
    wobble = 0.78 + 0.22 * np.sin(2 * np.pi * 1.8 * t + 0.7)
    return body * envelope * wobble


def chime(freq: float, duration: float = 1.6, amp: float = 0.08) -> np.ndarray:
    length = int(duration * SR)
    t = np.arange(length) / SR
    attack = np.clip(t / 0.008, 0, 1)
    decay = np.exp(-t / 0.55)
    wave_data = (
        np.sin(2 * np.pi * freq * t)
        + 0.45 * np.sin(2 * np.pi * freq * 2.01 * t)
        + 0.18 * np.sin(2 * np.pi * freq * 3.99 * t)
    )
    return wave_data * attack * decay * amp


def low_boom(duration: float = 0.8) -> np.ndarray:
    length = int(duration * SR)
    t = np.arange(length) / SR
    freq = 70 * np.exp(-t * 5) + 38
    phase = 2 * np.pi * np.cumsum(freq) / SR
    return np.sin(phase) * np.exp(-t / 0.26) * 0.22


# Crowd bed
add(cheer_noise(4.4), 0.28, 0.0, 0.19)

# Applause cluster
count = 130
for _ in range(count):
    at = rng.uniform(0.12, 4.7)
    pan = rng.uniform(-0.8, 0.8)
    amp = rng.uniform(0.08, 0.3) * (0.55 + 0.45 * math.exp(-max(0, at - 0.2) / 2.0))
    add(clap(rng.uniform(0.045, 0.11)), at, pan, amp)

# Congratulatory chime motif
notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
for index, note in enumerate(notes):
    add(chime(note, 2.0 - index * 0.13, 0.085), 0.12 + index * 0.115, -0.2 + index * 0.08)
add(chime(523.25, 2.8, 0.055), 0.72, 0.0)
add(chime(783.99, 2.4, 0.04), 0.78, 0.2)

# Low impact and a little shimmer
add(low_boom(), 0.05, 0.0, 0.9)
shimmer = rng.normal(0, 1, int(1.8 * SR))
shimmer = np.convolve(shimmer, np.ones(8) / 8, mode="same") * np.exp(-np.arange(len(shimmer)) / SR / 0.5)
add(shimmer, 0.1, 0.0, 0.025)

# Gentle stereo width
right += np.roll(left, int(0.008 * SR)) * 0.04
left += np.roll(right, int(0.006 * SR)) * 0.025

# Fade the final tail and normalize
fade_len = int(0.45 * SR)
fade = np.linspace(1, 0, fade_len)
left[-fade_len:] *= fade
right[-fade_len:] *= fade
peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-9)
left *= 0.82 / peak
right *= 0.82 / peak

stereo = np.stack([left, right], axis=1)
pcm = np.clip(stereo * 32767, -32768, 32767).astype(np.int16)
out = Path(__file__).resolve().parent.parent / "public" / "assets" / "winner-cheer.wav"
with wave.open(str(out), "wb") as handle:
    handle.setnchannels(2)
    handle.setsampwidth(2)
    handle.setframerate(SR)
    handle.writeframes(pcm.tobytes())
print(f"Wrote {out} ({out.stat().st_size / 1024:.0f} KB, {DURATION}s)")