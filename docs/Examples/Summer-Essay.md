---
title: "The Long Light"
date: 2026-06-21
---

<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Summer Essay](https://paw-hermansen.github.io/Markdown-Viewditor/Examples/Summer-Essay.html)
> — or open `Summer-Essay.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

<!-- mermaid: theme=tinted -->
<!-- vega-lite: theme=tinted -->

# The Long Light

Summer at 60° N is not really about heat. It is about light that stays: a
quarter of a year when it is still bright at ten in the evening and grey-blue at
four in the morning. ==Nothing about it lasts==, which is exactly why everyone
tries to do everything in it at once.

> Plan for six weeks of summer and you get six weeks. Leave it alone and you get
> one long Tuesday, and then it is September.

## How High the Sun Gets

The noon sun never climbs straight overhead this far from the equator. Its
highest angle is a single subtraction:

$$h_{\max} = 90^\circ - \left|\, \phi - \delta \,\right|$$

with $\phi$ the latitude and $\delta$ the solar declination, which reaches
$\delta = 23.4^\circ$ around [the solstice](#the-road-south). At 60° N that puts
the sun at $53.4^\circ$ — low enough that the evening shadows stretch for hours,
and the light stays warm long after the thermometer has given up.

## The Road South

Six weeks of travel, planned badly in a kitchen and refined ever since:

```mermaid
gantt
    title Six weeks, roughly
    dateFormat YYYY-MM-DD
    section Travel
    Night train south      :2026-07-04, 2d
    Coast road by bicycle  :2026-07-06, 12d
    section Staying put
    One village, one beach :2026-07-18, 16d
    section Coming home
    Inland, slow trains    :2026-08-03, 9d
```

The middle block is the one that matters. Everyone remembers the travelling and
forgets that the point of it was to stop somewhere.

### The Notebook

All of this started as a list in a text file, typed in a tent with cold hands in
July. You learn the shortcuts fast when the battery is low:
<kbd>Ctrl</kbd>+<kbd>S</kbd> after every paragraph,
<kbd>Ctrl</kbd>+<kbd>Tab</kbd> to flick between the packing list and the route,
<kbd>Ctrl</kbd>+<kbd>F</kbd> to find the name of the beach you wrote down a week
ago and cannot spell.

The packing list, in the end, was a small program that complained about weight:

```python
PACK = {"tent": 1.9, "sleeping bag": 0.8, "stove": 0.4, "rain shell": 0.3}

def pack_weight(limit_kg: float = 8.0) -> float:
    """Total pack weight, and whether the trip is still walkable."""
    total = sum(PACK.values())
    return total if total <= limit_kg else float("inf")
```

## Swimming Weather

Water temperature on the same coast over one July, measured in the morning
before anyone sensible was awake:

| Place              | Water (°C) | Verdict                                   |
| ------------------ | ---------: | ----------------------------------------- |
| Harbour steps      |       14.2 | ==Bracing== — two minutes and out[^boats] |
| North beach        |       17.8 | Fine once the sun is on the water         |
| The river bend     |       19.6 | Warm enough to stay in until the light goes |
| The lake inland    |       21.0 | Swimming pool with reeds                  |

The last column is the only one anyone actually keeps.

## Daylight by the Month

```vega-lite
{"width": 380, "height": 120,
 "data": {"values": [{"m":"Jan","d":6.5},{"m":"Feb","d":8.8},{"m":"Mar","d":11.9},{"m":"Apr","d":15.1},{"m":"May","d":18.2},{"m":"Jun","d":19.7},{"m":"Jul","d":18.9},{"m":"Aug","d":16.3},{"m":"Sep","d":13.2},{"m":"Oct","d":10.1},{"m":"Nov","d":7.3},{"m":"Dec","d":5.9}]},
 "mark": {"type": "line", "point": true, "interpolate": "monotone"},
 "encoding": {
   "x": {"field": "m", "type": "ordinal", "title": "Month"},
   "y": {"field": "d", "type": "quantitative", "title": "Daylight (h)", "scale": {"zero": false}}
 }}
```

Two and a half hours of daylight separate the end of June from the middle of
May, and it all arrives while you are busy planning the trip.

---

The long light is a loan, not a gift. Write things down.

[^boats]: The harbour also rents kayaks by the hour, which is the correct
    reading of the harbour.
