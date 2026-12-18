---
title: "Leaf Fall"
date: 2026-10-12
---

<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Fall Essay](https://paw-hermansen.github.io/Markdown-Viewditor/Examples/Fall-Essay.html)
> — or open `Fall-Essay.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

<!-- mermaid: theme=tinted -->
<!-- vega-lite: theme=tinted -->

# Leaf Fall

Autumn is the season of ==unfinished business==. The garden is still producing —
the last tomatoes ripen on the windowsill, the apples come down in a hurry —
while the trees are already dismantling themselves for the winter. Everything
is closing and arriving at the same time.

> Season of mists and mellow fruitfulness,
> Close bosom-friend of the maturing sun.[^keats]

## Why the Leaves Turn

A leaf is a factory, and the green is one machine in it. Chlorophyll —
$\ce{C55H72MgN4O5}$ for the commonest form — is rebuilt all summer and broken
down the moment the tree stops paying for it. What is left behind was there all
along:

| Pigment       | Colour            | When you see it                          |
| ------------- | ----------------- | ---------------------------------------- |
| Chlorophyll   | Green             | All summer, while the tree is feeding    |
| Carotenoids   | Yellow, orange    | Once the chlorophyll fades               |
| Anthocyanins  | Red, purple       | Bright days and cold nights in October   |

The reds are the only ones that are made *after* the season turns. They cost
the tree sugar at a time when sugar is the point — which is why the best colour
comes after a dry, bright autumn and not a grey one.

```mermaid
graph LR
    A[Cold night, short day] --> B[Tree seals the leaf off]
    B --> C[Chlorophyll is broken down]
    C --> D[Yellow and orange show through]
    C --> E[Sugar trapped in the leaf]
    E --> F[Red pigment is built from it]
    D --> G[Leaf falls]
    F --> G
```

## How Fast the Green Goes

The breakdown is ordinary chemistry: a pigment remaining after $t$ days of
shortening light follows a first-order decay,

$$C(t) = C_0 \, e^{-\lambda t}, \qquad t_{1/2} = \frac{\ln 2}{\lambda}$$

With $\lambda \approx 0.12\,\mathrm{d}^{-1}$ the green halves in about six days.
Add a windy week and the whole canopy is down before the decay has finished.

```python
import math

def pigment_left(day: float, lam: float = 0.12) -> float:
    """Fraction of the original chlorophyll left `day` days after the leaf is sealed off."""
    return math.exp(-lam * day)
```

## The Week of Work

One cold afternoon each year is enough for all of it:

- Sweep the beech leaves onto the beds before the rain flattens them
- Bring in the tender pots — a single frost takes the whole plant
- Lift the last of the carrots, wash them, and store them in damp sand
- Cut the apple wood into lengths and stack it somewhere with a draught
- [ ] Leave one corner of the garden completely alone for the insects

---

The trees are not dying back so much as banking. Everything that falls in
October is spent in April, and the same sugar that colours the leaf pays for the
bud.

[^keats]: John Keats, *To Autumn* (1820), the opening lines. The poem was written
    in Winchester after a walk by the river — an afternoon of exactly the kind it
    describes.
