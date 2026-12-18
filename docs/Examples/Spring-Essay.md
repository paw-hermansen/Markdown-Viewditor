---
title: "The Garden Wakes"
date: 2026-03-20
---

<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Spring Essay](https://paw-hermansen.github.io/Markdown-Viewditor/Examples/Spring-Essay.html)
> — or open `Spring-Essay.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

<!-- mermaid: theme=tinted -->
<!-- vega-lite: theme=tinted -->

# The Garden Wakes

Spring is the least dramatic of the seasons. Nothing happens for weeks, and then
everything happens in the same week. The crocuses were ==the first thing that
moved==; the borders were still ~~a winter mess~~ a brown and orderly mess the
day before; by the weekend the whole bed had changed its mind.[^equinox]

The gardener's name for this is [phenology](https://en.wikipedia.org/Phenology):
the study of when things happen, not by the calendar but by the weather.

## Counting the Warmth

Plants do not read the date. They add up warmth, and the standard bookkeeping
unit is the [growing degree-day](https://en.wikipedia.org/Growing_degree-day):

$$GDD = \max\left(0,\; T_\text{avg} - T_\text{base}\right), \qquad
GDD_\text{season} = \sum_{d=1}^{n} GDD_d$$

For most garden plants $T_\text{base} = \pu{10 °C}$. A week of mild overcast
weather can add more to the total than one hot afternoon and three cold ones —
which is why the garden suddenly catches up in April.

## What a Bulb Does Between January and May

```mermaid
graph TD
    A[Roots in the cold soil] --> B[Leaf tips break the surface]
    B --> C[Leaves feed the bulb]
    C --> D{Enough stored sugar?}
    D -->|yes| E[Flower stem pushes up]
    D -->|no| F[Leaf only — try again next year]
    E --> G[Flower opens]
    G --> H[Seed set, leaves die back]
    H --> A
```

Everything a bulb does in March it paid for in the previous June. The display
in the bed is a year old by the time you see it.

## The Bloom Calendar {#bloom-calendar}

A record kept over four springs in one small garden, first flower seen each
year:

| Plant        | Colour         | Typical first flower | Days after the crocus |
| ------------ | -------------- | -------------------: | --------------------: |
| Crocus       | Purple, yellow |            20 March   |                   0   |
| Daffodil     | Yellow         |            29 March   |                   9   |
| Tulip        | Red, white     |            12 April   |                  23   |
| Lilac        | Pale violet    |              3 May    |                  44   |
| Apple blossom| White, pink    |             10 May   |                  51   |

The column on the right is the only one that stays roughly constant year to
year. Weather moves the dates; it moves them together.

## Jobs for the First Warm Weekend

- [x] Cut back the dead grasses before the birds start nesting in them
- [x] Turn the compost, and spread what is finished on the empty beds
- [ ] Sow sweet peas — they want cool soil and a long start
- [ ] Tie in the climbing rose before it decides its own shape

---

Spring rewards the patient and the observant in about equal measure. Keep the
[bloom calendar](#bloom-calendar) for a few years and the season stops being a
surprise — it becomes a forecast.

[^equinox]: The March equinox is the day the sun crosses the celestial equator
    northward: nearly equal day and night everywhere on earth, and — here, at
    least — still a fortnight of cold to get through.
