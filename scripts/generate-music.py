#!/usr/bin/env python3
"""Generate a seamless, locally-hosted draw-night music loop.

The project does not depend on any online audio source. Run this script with a
Python environment that has numpy (the bundled DSH runtime works) to rebuild:

    python scripts/generate-music.py
"""

from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np

SAMPLE_RATE = 22050
BPM = 96
BEATS_PER_BAR = 4
BARS = 8
BEAT = 60.0 / BPM
BAR = BEAT * BEATS_PER_BAR
LOOP_SECONDS = BAR * BARS
N = int(round(LOOP_SECONDS * SAMPLE_RATE))
TAIL = int(1.8 * SAMPLE_RATE)
TOTAL = N + TAIL

rng = np.random.default_rng(20261220)
t = np.arange(TOTAL) / SAMPLE_RATE


def midi(note: int) -> float:
    return 440.0 * (2.0 ** ((note - 69) / 12.0))


CHORDS = [
    # Cmaj9 / G/B / Am7 / Fmaj9, a warm four-bar cycle.
    [48, 52, 55, 59, 62],
    [47, 50, 55, 59, 62],
    [45, 48, 52, 55, 59],
    [41, 45, 48, 52, 55],
    [48, 52, 55, 59, 64],
    [47, 50, 55, 59, 62],
    [45, 48, 52, 57, 60],
    [41, 45, 48, 52, 57],
]

BASS_NOTES = [36, 35, 33, 29, 36, 35, 33, 29]

left = np.zeros(TOTAL, dtype=np.float64)
right = np.zeros(TOTAL, dtype=np.float64)


def add_signal(start: float, signal: np.ndarray, pan: float = 0.0) -> None:
    """Add a signal at a time offset with a simple equal-power pan."""
    index = int(round(start * SAMPLE_RATE))
    if index < 0:
        signal = signal[-index:]
        index = 0
    if index >= TOTAL or len(signal) == 0:
        return
    usable = min(len(signal), TOTAL - index)
    if usable <= 0:
        return
    pan = float(np.clip(pan, -1.0, 1.0))
    left_gain = math.sqrt((1.0 - pan) / 2.0)
    right_gain = math.sqrt((1.0 + pan) / 2.0)
    left[index:index + usable] += signal[:usable] * left_gain
    right[index:index + usable] += signal[:usable] * right_gain


def pad_note(freq: float, duration: float, amp: float = 0.05) -> np.ndarray:
    length = int(duration * SAMPLE_RATE)
    time = np.arange(length) / SAMPLE_RATE
    attack = np.clip(time / 0.65, 0.0, 1.0) ** 1.5
    release = np.clip((duration - time) / 1.0, 0.0, 1.0)
    envelope = attack * release
    wave_data = (
        np.sin(2 * np.pi * freq * time)
        + 0.28 * np.sin(2 * np.pi * freq * 2 * time + 0.35)
        + 0.12 * np.sin(2 * np.pi * freq * 3 * time + 0.9)
    )
    lfo = 0.88 + 0.12 * np.sin(2 * np.pi * 0.13 * time + 0.4)
    return wave_data * envelope * lfo * amp


def pluck(freq: float, duration: float, amp: float = 0.12) -> np.ndarray:
    length = int(duration * SAMPLE_RATE)
    time = np.arange(length) / SAMPLE_RATE
    attack = np.clip(time / 0.006, 0.0, 1.0)
    decay = np.exp(-time / 0.26)
    release = np.clip((duration - time) / 0.18, 0.0, 1.0)
    envelope = attack * decay * release
    wave_data = (
        np.sin(2 * np.pi * freq * time)
        + 0.38 * np.sin(2 * np.pi * freq * 2.001 * time)
        + 0.17 * np.sin(2 * np.pi * freq * 3.002 * time)
        + 0.07 * np.sin(2 * np.pi * freq * 4.999 * time)
    )
    return wave_data * envelope * amp


def bass_note(freq: float, duration: float, amp: float = 0.15) -> np.ndarray:
    length = int(duration * SAMPLE_RATE)
    time = np.arange(length) / SAMPLE_RATE
    attack = np.clip(time / 0.02, 0.0, 1.0)
    decay = np.exp(-time / 0.62)
    release = np.clip((duration - time) / 0.15, 0.0, 1.0)
    envelope = attack * decay * release
    wave_data = np.sin(2 * np.pi * freq * time) + 0.18 * np.sin(2 * np.pi * freq * 2 * time)
    return wave_data * envelope * amp


def kick(duration: float = 0.28, amp: float = 0.22) -> np.ndarray:
    length = int(duration * SAMPLE_RATE)
    time = np.arange(length) / SAMPLE_RATE
    freq = 60.0 * np.exp(-time * 13.0) + 38.0
    phase = 2 * np.pi * np.cumsum(freq) / SAMPLE_RATE
    envelope = np.exp(-time * 17.0)
    return np.sin(phase) * envelope * amp


def shaker(duration: float = 0.12, amp: float = 0.035, seed: int = 0) -> np.ndarray:
    local_rng = np.random.default_rng(seed)
    length = int(duration * SAMPLE_RATE)
    time = np.arange(length) / SAMPLE_RATE
    noise = local_rng.normal(0.0, 1.0, length)
    # Simple first-order high-pass to keep only airy high frequencies.
    filtered = np.empty_like(noise)
    filtered[0] = noise[0]
    for i in range(1, length):
        filtered[i] = 0.82 * (filtered[i - 1] + noise[i] - noise[i - 1])
    envelope = np.exp(-time / 0.032) * np.clip(time / 0.004, 0.0, 1.0)
    return filtered * envelope * amp


def echo(signal: np.ndarray, delay_seconds: float, feedback: float = 0.28) -> np.ndarray:
    delay = int(delay_seconds * SAMPLE_RATE)
    result = signal.copy()
    for repeat in range(1, 4):
        offset = delay * repeat
        if offset >= len(signal):
            break
        result[offset:] += signal[:-offset] * (feedback ** repeat)
    return result


# --- Pads, bass, arpeggio -------------------------------------------------
for bar_index, chord in enumerate(CHORDS):
    start = bar_index * BAR
    for tone_index, note in enumerate(chord):
        pan = [-0.28, 0.22, -0.12, 0.3, 0.05][tone_index % 5]
        add_signal(start - 0.12, pad_note(midi(note), BAR + 0.8, 0.045), pan)

    bass = bass_note(midi(BASS_NOTES[bar_index]), BAR * 0.9, 0.135)
    add_signal(start, bass, 0.0)
    add_signal(start + BAR * 0.58, bass_note(midi(BASS_NOTES[bar_index]), BAR * 0.34, 0.055), 0.0)

    # Eighth-note arpeggio built from the upper chord tones.
    pattern = [0, 2, 4, 3, 1, 3, 4, 2]
    for step, tone_index in enumerate(pattern):
        note = chord[tone_index % len(chord)] + 12 + (12 if step in (2, 6) else 0)
        at = start + step * BEAT / 2
        pan = -0.55 if step % 2 == 0 else 0.55
        pluck_signal = pluck(midi(note), 0.72, 0.087)
        add_signal(at, pluck_signal, pan)
        add_signal(at + 0.31, pluck_signal * 0.23, -pan)

    # Soft heartbeat and shaker.
    add_signal(start, kick(), 0.0)
    add_signal(start + BAR * 0.55, kick(0.2, 0.12), 0.0)
    for step in range(4):
        add_signal(
            start + step * BEAT + BEAT / 2,
            shaker(seed=bar_index * 11 + step),
            0.22 if step % 2 else -0.2,
        )

    # A quiet high shimmer for depth.
    shimmer = pad_note(midi(chord[-1] + 24), BAR * 0.8, 0.018)
    add_signal(start + 0.08, shimmer, 0.0)


# A simple opening motif on the first bar of each four-bar cycle.
motif = [76, 79, 84, 81, 79, 76]
for index, note in enumerate(motif):
    add_signal(index * BEAT * 0.62 + 0.15, pluck(midi(note), 1.1, 0.08), -0.2 + (index % 2) * 0.4)


# --- Width, tail wrapping, master ----------------------------------------
left = echo(left, 0.19, 0.2)
right = echo(right + np.roll(left, int(0.012 * SAMPLE_RATE)) * 0.08, 0.23, 0.18)

# Wrap the reverb tail around to the beginning for a seamless loop.
left[:TAIL] += left[N:N + TAIL] * 0.78
right[:TAIL] += right[N:N + TAIL] * 0.78
left = left[:N]
right = right[:N]

# Gentle 12 ms edge fades prevent any click at the loop point.
edge = int(0.012 * SAMPLE_RATE)
fade = np.linspace(0.0, 1.0, edge)
left[:edge] *= fade
right[:edge] *= fade
left[-edge:] *= fade[::-1]
right[-edge:] *= fade[::-1]

peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-9)
gain = 0.78 / peak
left *= gain
right *= gain

stereo = np.stack([left, right], axis=1)
pcm = np.clip(stereo * 32767.0, -32768.0, 32767.0).astype(np.int16)

out = Path(__file__).resolve().parent.parent / "public" / "assets" / "draw-music.wav"
out.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(out), "wb") as handle:
    handle.setnchannels(2)
    handle.setsampwidth(2)
    handle.setframerate(SAMPLE_RATE)
    handle.writeframes(pcm.tobytes())

print(f"Wrote {out} ({out.stat().st_size / 1024 / 1024:.1f} MB, {LOOP_SECONDS:.1f}s, {SAMPLE_RATE} Hz stereo)")