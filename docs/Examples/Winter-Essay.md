---
title: "The First Hard Frost"
date: 2026-12-21
---

<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Winter Essay](https://paw-hermansen.github.io/Markdown-Viewditor/Examples/Winter-Essay.html)
> — or open `Winter-Essay.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

<!-- mermaid: theme=tinted -->
<!-- vega-lite: theme=tinted -->

# The First Hard Frost

The first hard frost of the year arrives overnight and without ceremony. One
evening the garden is still ==holding on== — a smear of green in the beds, the
birch leaves ~~still clinging~~ thin and brown — and in the morning every
horizontal surface carries a fringe of white needles.[^hoarfrost]

> Snow does not make the world silent. It makes it *unamplified*: the only
> sounds you hear are the ones that were actually made.

## The Physics of a Quiet Morning

Sound loses energy as it travels, and cold dry air takes more of it than a
damp summer evening does. The intensity left after $x$ metres follows a plain
exponential decay:

$$I(x) = I_0 \, e^{-\alpha(f)\, x}$$

where $\alpha$ grows with frequency. That is why a distant church bell reaches
you as a soft low note while the same bell across the street arrives bright and
sharp — the high frequencies have been absorbed on the way.

Snow does a second kind of dampening. Fresh snowfall is mostly trapped air, and
trapped air is exactly what acoustic foam is made of. Three things happen at
once on a morning like this:

- The snow absorbs the sound a bare field would have bounced back.
- The cold, still air refuses to carry anything sideways.
- And there is simply less happening: fewer engines, fewer birds, fewer feet.

The result reads as silence but is really ==a list of everything that is not
there==.

## How Hoarfrost Is Made

Hoarfrost never passes through water. It grows straight out of the air onto
anything cold enough to catch it.

```mermaid
graph LR
    A[Water vapour in the air] -->|"cools below the frost point"| B{Surface below 0 °C?}
    B -->|yes| C[Vapour freezes onto the surface]
    B -->|no| D[Nothing happens]
    C --> E[Feathery needles on twigs, fences, grass]
```

The needles grow into the wind, which is why one side of a fence post is
furred white and the other is bare wood.

## Snow Underfoot

Not all snow is the same snow. Density decides whether you break through it or
skate on top of it:

| Snow                     | Density (kg/m³) | Walking on it            |
| ------------------------ | --------------: | ------------------------ |
| Fresh powder             |           30–70 | Squeaks below the boot   |
| Settled snow             |          150–250 | Holds a clean boot print |
| Refrozen old snow        |          300–500 | Breaks in slabs          |
| Wind-packed drift        |          250–400 | Hard enough for a dog    |

## The Shortest Day {#shortest-day}

Midwinter is a matter of arithmetic, not of feeling. Day length at latitude
$\phi$ on a day with solar declination $\delta$ is set by the hour angle
$\omega_0$ at which the sun crosses the horizon:

$$\cos(\omega_0) = -\tan(\phi)\,\tan(\delta), \qquad D = \frac{2\,\omega_0}{15^\circ/\mathrm{h}}$$

At 60° N on [21 December](#shortest-day) the declination is $\delta \approx
-23.4^\circ$, and the sum gives a little over six hours of daylight. A small
piece of arithmetic for a large piece of the year's mood.

```python
import math

def day_length(latitude: float, declination: float) -> float:
    """Hours of daylight at `latitude` for a given solar `declination` (degrees)."""
    lat, dec = math.radians(latitude), math.radians(declination)
    omega = math.acos(-math.tan(lat) * math.tan(dec))
    return math.degrees(omega) / 7.5  # 2 * omega, 15 degrees per hour
```

## Before the Freeze

A short checklist, written in November and worked through in one cold
afternoon:

- [x] Drain the garden hose and shut off the outside tap
- [x] Carry the terracotta pots into the shed — wet soil splits them when it freezes
- [ ] Hang the bird feeder, and keep it filled until March

---

Winter does its best work while most of the world is indoors. The trick is
simply to go out and look at it.

[^hoarfrost]: Hoarfrost forms when water vapour meets a surface colder than the
    freezing point and turns directly into ice, skipping the liquid phase. The
    crystals keep the shape of the airflow that grew them.
