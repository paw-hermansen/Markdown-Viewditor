<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Vega-Lite Charts](https://paw-hermansen.github.io/Markdown-Viewditor/VegaLite.html)
> — or open `VegaLite.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

<!-- vega-lite: theme=tinted -->


# Vega-Lite Charts

Markdown Viewditor renders charts from raw
[Vega-Lite](https://vega.github.io/vega-lite/) JSON specifications in
fenced code blocks with the `vega-lite` language identifier. The full
Vega-Lite grammar is supported — marks, layers, transforms, log/time
scales, legends, themes — with one deliberate restriction: data must be
inline. Vega-Lite's own `data.url` loading from files or the web is
disabled (see [Data Policy](#data-policy)). Charts export everywhere:
HTML, PDF, ODT and DOCX.

Vega-Lite is loaded lazily: the chart engine only activates when your
document contains a `vega-lite` code block.

## Quick Start

Write a fenced code block with the `vega-lite` language identifier and a
complete Vega-Lite specification as the content:

````
```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true, "interpolate": "monotone" },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 320,
  "height": 200,
  "title": "My first chart"
}
```
````

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true, "interpolate": "monotone" },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 320,
  "height": 200,
  "title": "My first chart"
}
```

The fence body is a complete Vega-Lite specification. Chart size comes
from the spec's own `width`/`height` (or `autosize`); host options like
alignment and scaling are fence attributes (see
[Settings](#settings)).

## Chart Types

Every example below shows the markdown source first and the chart it
renders. The specs are complete — copy any of them into your own
document and adjust the data.

### Bar Chart

````
```vega-lite
{
  "data": {
    "values": [
      {"quarter": "Q1", "sales": 120},
      {"quarter": "Q2", "sales": 155},
      {"quarter": "Q3", "sales": 142},
      {"quarter": "Q4", "sales": 190}
    ]
  },
  "mark": { "type": "bar", "color": "steelblue" },
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" }
  },
  "width": 320,
  "height": 200,
  "title": "Quarterly sales"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"quarter": "Q1", "sales": 120},
      {"quarter": "Q2", "sales": 155},
      {"quarter": "Q3", "sales": 142},
      {"quarter": "Q4", "sales": 190}
    ]
  },
  "mark": { "type": "bar", "color": "steelblue" },
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" }
  },
  "width": 320,
  "height": 200,
  "title": "Quarterly sales"
}
```

### Stacked Bars

A `color` encoding splits each bar into segments and adds a legend:

````
```vega-lite
{
  "data": {
    "values": [
      {"quarter": "Q1", "product": "Alpha", "sales": 70},
      {"quarter": "Q1", "product": "Beta", "sales": 50},
      {"quarter": "Q2", "product": "Alpha", "sales": 78},
      {"quarter": "Q2", "product": "Beta", "sales": 77},
      {"quarter": "Q3", "product": "Alpha", "sales": 72},
      {"quarter": "Q3", "product": "Beta", "sales": 70},
      {"quarter": "Q4", "product": "Alpha", "sales": 95},
      {"quarter": "Q4", "product": "Beta", "sales": 95}
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" },
    "color": { "field": "product", "type": "nominal", "title": "Product" }
  },
  "width": 320,
  "height": 220,
  "title": "Sales by product"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"quarter": "Q1", "product": "Alpha", "sales": 70},
      {"quarter": "Q1", "product": "Beta", "sales": 50},
      {"quarter": "Q2", "product": "Alpha", "sales": 78},
      {"quarter": "Q2", "product": "Beta", "sales": 77},
      {"quarter": "Q3", "product": "Alpha", "sales": 72},
      {"quarter": "Q3", "product": "Beta", "sales": 70},
      {"quarter": "Q4", "product": "Alpha", "sales": 95},
      {"quarter": "Q4", "product": "Beta", "sales": 95}
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" },
    "color": { "field": "product", "type": "nominal", "title": "Product" }
  },
  "width": 320,
  "height": 220,
  "title": "Sales by product"
}
```

### Line Chart

A `"type": "temporal"` field on the x axis gets a real date axis —
Vega-Lite parses ISO dates and picks the tick format:

````
```vega-lite
{
  "data": {
    "values": [
      {"date": "2025-01-01", "users": 120},
      {"date": "2025-02-01", "users": 165},
      {"date": "2025-03-01", "users": 210},
      {"date": "2025-04-01", "users": 195},
      {"date": "2025-05-01", "users": 260},
      {"date": "2025-06-01", "users": 305}
    ]
  },
  "mark": { "type": "line", "point": true, "interpolate": "monotone", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "date", "type": "temporal", "title": "Month" },
    "y": { "field": "users", "type": "quantitative", "title": "Active users" }
  },
  "width": 360,
  "height": 200,
  "title": "Monthly active users"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"date": "2025-01-01", "users": 120},
      {"date": "2025-02-01", "users": 165},
      {"date": "2025-03-01", "users": 210},
      {"date": "2025-04-01", "users": 195},
      {"date": "2025-05-01", "users": 260},
      {"date": "2025-06-01", "users": 305}
    ]
  },
  "mark": { "type": "line", "point": true, "interpolate": "monotone", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "date", "type": "temporal", "title": "Month" },
    "y": { "field": "users", "type": "quantitative", "title": "Active users" }
  },
  "width": 360,
  "height": 200,
  "title": "Monthly active users"
}
```

### Scatter Plot

`color` and `size` encodings map more fields onto the same points:

````
```vega-lite
{
  "data": {
    "values": [
      {"hp": 110, "mpg": 32, "cyl": 4, "origin": "Asia"},
      {"hp": 130, "mpg": 29, "cyl": 4, "origin": "Asia"},
      {"hp": 95, "mpg": 36, "cyl": 4, "origin": "Asia"},
      {"hp": 160, "mpg": 24, "cyl": 6, "origin": "Asia"},
      {"hp": 150, "mpg": 26, "cyl": 6, "origin": "Europe"},
      {"hp": 200, "mpg": 21, "cyl": 6, "origin": "Europe"},
      {"hp": 120, "mpg": 30, "cyl": 4, "origin": "Europe"},
      {"hp": 180, "mpg": 22, "cyl": 6, "origin": "Europe"},
      {"hp": 250, "mpg": 18, "cyl": 8, "origin": "USA"},
      {"hp": 300, "mpg": 15, "cyl": 8, "origin": "USA"},
      {"hp": 220, "mpg": 19, "cyl": 8, "origin": "USA"},
      {"hp": 175, "mpg": 22, "cyl": 6, "origin": "USA"}
    ]
  },
  "mark": { "type": "point", "filled": true, "opacity": 0.8 },
  "encoding": {
    "x": { "field": "hp", "type": "quantitative", "title": "Power (hp)" },
    "y": { "field": "mpg", "type": "quantitative", "title": "Fuel economy (mpg)" },
    "color": { "field": "origin", "type": "nominal", "title": "Origin" },
    "size": { "field": "cyl", "type": "quantitative", "title": "Cylinders" }
  },
  "width": 340,
  "height": 240,
  "title": "Cars: power vs. economy"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"hp": 110, "mpg": 32, "cyl": 4, "origin": "Asia"},
      {"hp": 130, "mpg": 29, "cyl": 4, "origin": "Asia"},
      {"hp": 95, "mpg": 36, "cyl": 4, "origin": "Asia"},
      {"hp": 160, "mpg": 24, "cyl": 6, "origin": "Asia"},
      {"hp": 150, "mpg": 26, "cyl": 6, "origin": "Europe"},
      {"hp": 200, "mpg": 21, "cyl": 6, "origin": "Europe"},
      {"hp": 120, "mpg": 30, "cyl": 4, "origin": "Europe"},
      {"hp": 180, "mpg": 22, "cyl": 6, "origin": "Europe"},
      {"hp": 250, "mpg": 18, "cyl": 8, "origin": "USA"},
      {"hp": 300, "mpg": 15, "cyl": 8, "origin": "USA"},
      {"hp": 220, "mpg": 19, "cyl": 8, "origin": "USA"},
      {"hp": 175, "mpg": 22, "cyl": 6, "origin": "USA"}
    ]
  },
  "mark": { "type": "point", "filled": true, "opacity": 0.8 },
  "encoding": {
    "x": { "field": "hp", "type": "quantitative", "title": "Power (hp)" },
    "y": { "field": "mpg", "type": "quantitative", "title": "Fuel economy (mpg)" },
    "color": { "field": "origin", "type": "nominal", "title": "Origin" },
    "size": { "field": "cyl", "type": "quantitative", "title": "Cylinders" }
  },
  "width": 340,
  "height": 240,
  "title": "Cars: power vs. economy"
}
```

### Area Chart

`"mark": { "type": "area", "line": true }` draws the outline on top of
the filled band; `color` stacks the channels:

````
```vega-lite
{
  "data": {
    "values": [
      {"month": "Jan", "channel": "Direct", "visits": 40},
      {"month": "Jan", "channel": "Search", "visits": 28},
      {"month": "Jan", "channel": "Social", "visits": 12},
      {"month": "Feb", "channel": "Direct", "visits": 44},
      {"month": "Feb", "channel": "Search", "visits": 33},
      {"month": "Feb", "channel": "Social", "visits": 18},
      {"month": "Mar", "channel": "Direct", "visits": 48},
      {"month": "Mar", "channel": "Search", "visits": 36},
      {"month": "Mar", "channel": "Social", "visits": 25},
      {"month": "Apr", "channel": "Direct", "visits": 52},
      {"month": "Apr", "channel": "Search", "visits": 42},
      {"month": "Apr", "channel": "Social", "visits": 32},
      {"month": "May", "channel": "Direct", "visits": 58},
      {"month": "May", "channel": "Search", "visits": 47},
      {"month": "May", "channel": "Social", "visits": 40}
    ]
  },
  "mark": { "type": "area", "line": true, "interpolate": "monotone", "opacity": 0.85 },
  "encoding": {
    "x": { "field": "month", "type": "ordinal", "title": "Month" },
    "y": { "field": "visits", "type": "quantitative", "title": "Visits (thousands)" },
    "color": { "field": "channel", "type": "nominal", "title": "Channel" }
  },
  "width": 320,
  "height": 220,
  "title": "Traffic by channel"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"month": "Jan", "channel": "Direct", "visits": 40},
      {"month": "Jan", "channel": "Search", "visits": 28},
      {"month": "Jan", "channel": "Social", "visits": 12},
      {"month": "Feb", "channel": "Direct", "visits": 44},
      {"month": "Feb", "channel": "Search", "visits": 33},
      {"month": "Feb", "channel": "Social", "visits": 18},
      {"month": "Mar", "channel": "Direct", "visits": 48},
      {"month": "Mar", "channel": "Search", "visits": 36},
      {"month": "Mar", "channel": "Social", "visits": 25},
      {"month": "Apr", "channel": "Direct", "visits": 52},
      {"month": "Apr", "channel": "Search", "visits": 42},
      {"month": "Apr", "channel": "Social", "visits": 32},
      {"month": "May", "channel": "Direct", "visits": 58},
      {"month": "May", "channel": "Search", "visits": 47},
      {"month": "May", "channel": "Social", "visits": 40}
    ]
  },
  "mark": { "type": "area", "line": true, "interpolate": "monotone", "opacity": 0.85 },
  "encoding": {
    "x": { "field": "month", "type": "ordinal", "title": "Month" },
    "y": { "field": "visits", "type": "quantitative", "title": "Visits (thousands)" },
    "color": { "field": "channel", "type": "nominal", "title": "Channel" }
  },
  "width": 320,
  "height": 220,
  "title": "Traffic by channel"
}
```

### Histogram

`bin` on the x encoding and `aggregate: "count"` on y turn raw
measurements into a distribution:

````
```vega-lite
{
  "data": {
    "values": [
      {"v": 12}, {"v": 14}, {"v": 15}, {"v": 15}, {"v": 16},
      {"v": 17}, {"v": 17}, {"v": 18}, {"v": 18}, {"v": 18},
      {"v": 19}, {"v": 19}, {"v": 20}, {"v": 20}, {"v": 21},
      {"v": 21}, {"v": 22}, {"v": 23}, {"v": 23}, {"v": 25},
      {"v": 26}, {"v": 27}, {"v": 29}, {"v": 31}, {"v": 34}
    ]
  },
  "mark": { "type": "bar", "color": "teal" },
  "encoding": {
    "x": { "field": "v", "type": "quantitative", "bin": { "maxbins": 10 }, "title": "Response time (ms)" },
    "y": { "aggregate": "count", "type": "quantitative", "title": "Count" }
  },
  "width": 320,
  "height": 200,
  "title": "Response time distribution"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"v": 12}, {"v": 14}, {"v": 15}, {"v": 15}, {"v": 16},
      {"v": 17}, {"v": 17}, {"v": 18}, {"v": 18}, {"v": 18},
      {"v": 19}, {"v": 19}, {"v": 20}, {"v": 20}, {"v": 21},
      {"v": 21}, {"v": 22}, {"v": 23}, {"v": 23}, {"v": 25},
      {"v": 26}, {"v": 27}, {"v": 29}, {"v": 31}, {"v": 34}
    ]
  },
  "mark": { "type": "bar", "color": "teal" },
  "encoding": {
    "x": { "field": "v", "type": "quantitative", "bin": { "maxbins": 10 }, "title": "Response time (ms)" },
    "y": { "aggregate": "count", "type": "quantitative", "title": "Count" }
  },
  "width": 320,
  "height": 200,
  "title": "Response time distribution"
}
```

### Pie and Donut Charts

The `arc` mark with a `theta` encoding draws a pie; add `innerRadius`
for a donut:

````
```vega-lite
{
  "data": {
    "values": [
      {"browser": "Chrome", "share": 62},
      {"browser": "Safari", "share": 18},
      {"browser": "Edge", "share": 11},
      {"browser": "Firefox", "share": 6},
      {"browser": "Other", "share": 3}
    ]
  },
  "mark": { "type": "arc", "innerRadius": 60, "stroke": "#ffffff", "strokeWidth": 2 },
  "encoding": {
    "theta": { "field": "share", "type": "quantitative" },
    "color": { "field": "browser", "type": "nominal", "title": "Browser" }
  },
  "width": 220,
  "height": 220,
  "title": "Browser market share (%)"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"browser": "Chrome", "share": 62},
      {"browser": "Safari", "share": 18},
      {"browser": "Edge", "share": 11},
      {"browser": "Firefox", "share": 6},
      {"browser": "Other", "share": 3}
    ]
  },
  "mark": { "type": "arc", "innerRadius": 60, "stroke": "#ffffff", "strokeWidth": 2 },
  "encoding": {
    "theta": { "field": "share", "type": "quantitative" },
    "color": { "field": "browser", "type": "nominal", "title": "Browser" }
  },
  "width": 220,
  "height": 220,
  "title": "Browser market share (%)"
}
```

### Heatmap

One `rect` per cell, colored by value:

````
```vega-lite
{
  "data": {
    "values": [
      {"day": "Mon", "hour": 9, "load": 20},
      {"day": "Mon", "hour": 11, "load": 35},
      {"day": "Mon", "hour": 13, "load": 60},
      {"day": "Mon", "hour": 15, "load": 45},
      {"day": "Mon", "hour": 17, "load": 30},
      {"day": "Tue", "hour": 9, "load": 25},
      {"day": "Tue", "hour": 11, "load": 48},
      {"day": "Tue", "hour": 13, "load": 72},
      {"day": "Tue", "hour": 15, "load": 55},
      {"day": "Tue", "hour": 17, "load": 33},
      {"day": "Wed", "hour": 9, "load": 22},
      {"day": "Wed", "hour": 11, "load": 40},
      {"day": "Wed", "hour": 13, "load": 65},
      {"day": "Wed", "hour": 15, "load": 70},
      {"day": "Wed", "hour": 17, "load": 42},
      {"day": "Thu", "hour": 9, "load": 28},
      {"day": "Thu", "hour": 11, "load": 52},
      {"day": "Thu", "hour": 13, "load": 68},
      {"day": "Thu", "hour": 15, "load": 58},
      {"day": "Thu", "hour": 17, "load": 36}
    ]
  },
  "mark": { "type": "rect" },
  "encoding": {
    "x": { "field": "hour", "type": "ordinal", "title": "Hour" },
    "y": { "field": "day", "type": "nominal", "title": null, "sort": ["Mon", "Tue", "Wed", "Thu"] },
    "color": { "field": "load", "type": "quantitative", "title": "Load", "scale": { "scheme": "viridis" } }
  },
  "width": 300,
  "height": 180,
  "title": "Server load"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"day": "Mon", "hour": 9, "load": 20},
      {"day": "Mon", "hour": 11, "load": 35},
      {"day": "Mon", "hour": 13, "load": 60},
      {"day": "Mon", "hour": 15, "load": 45},
      {"day": "Mon", "hour": 17, "load": 30},
      {"day": "Tue", "hour": 9, "load": 25},
      {"day": "Tue", "hour": 11, "load": 48},
      {"day": "Tue", "hour": 13, "load": 72},
      {"day": "Tue", "hour": 15, "load": 55},
      {"day": "Tue", "hour": 17, "load": 33},
      {"day": "Wed", "hour": 9, "load": 22},
      {"day": "Wed", "hour": 11, "load": 40},
      {"day": "Wed", "hour": 13, "load": 65},
      {"day": "Wed", "hour": 15, "load": 70},
      {"day": "Wed", "hour": 17, "load": 42},
      {"day": "Thu", "hour": 9, "load": 28},
      {"day": "Thu", "hour": 11, "load": 52},
      {"day": "Thu", "hour": 13, "load": 68},
      {"day": "Thu", "hour": 15, "load": 58},
      {"day": "Thu", "hour": 17, "load": 36}
    ]
  },
  "mark": { "type": "rect" },
  "encoding": {
    "x": { "field": "hour", "type": "ordinal", "title": "Hour" },
    "y": { "field": "day", "type": "nominal", "title": null, "sort": ["Mon", "Tue", "Wed", "Thu"] },
    "color": { "field": "load", "type": "quantitative", "title": "Load", "scale": { "scheme": "viridis" } }
  },
  "width": 300,
  "height": 180,
  "title": "Server load"
}
```

### Box Plot

The `boxplot` mark computes quartiles and whiskers from the raw values:

````
```vega-lite
{
  "data": {
    "values": [
      {"group": "A", "v": 12}, {"group": "A", "v": 14}, {"group": "A", "v": 15},
      {"group": "A", "v": 16}, {"group": "A", "v": 17}, {"group": "A", "v": 18},
      {"group": "A", "v": 20}, {"group": "A", "v": 24},
      {"group": "B", "v": 18}, {"group": "B", "v": 20}, {"group": "B", "v": 21},
      {"group": "B", "v": 22}, {"group": "B", "v": 23}, {"group": "B", "v": 25},
      {"group": "B", "v": 27}, {"group": "B", "v": 30},
      {"group": "C", "v": 10}, {"group": "C", "v": 11}, {"group": "C", "v": 13},
      {"group": "C", "v": 14}, {"group": "C", "v": 15}, {"group": "C", "v": 17},
      {"group": "C", "v": 19}, {"group": "C", "v": 22}
    ]
  },
  "mark": { "type": "boxplot", "size": 40 },
  "encoding": {
    "x": { "field": "group", "type": "nominal", "title": "Group" },
    "y": { "field": "v", "type": "quantitative", "title": "Measurement" }
  },
  "width": 280,
  "height": 220,
  "title": "Measurement spread per group"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"group": "A", "v": 12}, {"group": "A", "v": 14}, {"group": "A", "v": 15},
      {"group": "A", "v": 16}, {"group": "A", "v": 17}, {"group": "A", "v": 18},
      {"group": "A", "v": 20}, {"group": "A", "v": 24},
      {"group": "B", "v": 18}, {"group": "B", "v": 20}, {"group": "B", "v": 21},
      {"group": "B", "v": 22}, {"group": "B", "v": 23}, {"group": "B", "v": 25},
      {"group": "B", "v": 27}, {"group": "B", "v": 30},
      {"group": "C", "v": 10}, {"group": "C", "v": 11}, {"group": "C", "v": 13},
      {"group": "C", "v": 14}, {"group": "C", "v": 15}, {"group": "C", "v": 17},
      {"group": "C", "v": 19}, {"group": "C", "v": 22}
    ]
  },
  "mark": { "type": "boxplot", "size": 40 },
  "encoding": {
    "x": { "field": "group", "type": "nominal", "title": "Group" },
    "y": { "field": "v", "type": "quantitative", "title": "Measurement" }
  },
  "width": 280,
  "height": 220,
  "title": "Measurement spread per group"
}
```

### Log Scales

`"scale": { "type": "log" }` on either axis handles data that spans
decades:

````
```vega-lite
{
  "data": {
    "values": [
      {"n": 1, "ms": 1},
      {"n": 10, "ms": 3},
      {"n": 100, "ms": 12},
      {"n": 1000, "ms": 60},
      {"n": 10000, "ms": 320},
      {"n": 100000, "ms": 1800}
    ]
  },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "n", "type": "quantitative", "scale": { "type": "log" }, "title": "Input size n" },
    "y": { "field": "ms", "type": "quantitative", "scale": { "type": "log" }, "title": "Time (ms)" }
  },
  "width": 340,
  "height": 220,
  "title": "Runtime vs. input size (log-log)"
}
```
````

```vega-lite
{
  "data": {
    "values": [
      {"n": 1, "ms": 1},
      {"n": 10, "ms": 3},
      {"n": 100, "ms": 12},
      {"n": 1000, "ms": 60},
      {"n": 10000, "ms": 320},
      {"n": 100000, "ms": 1800}
    ]
  },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "n", "type": "quantitative", "scale": { "type": "log" }, "title": "Input size n" },
    "y": { "field": "ms", "type": "quantitative", "scale": { "type": "log" }, "title": "Time (ms)" }
  },
  "width": 340,
  "height": 220,
  "title": "Runtime vs. input size (log-log)"
}
```

These ten types are only a starting point: every mark type, transform
and composition operator works — faceting, concatenation, repeats,
regression and so on. For more inspiration, see the
[example gallery](https://vega.github.io/vega-lite/examples/): every
chart there can be pasted into a `vega-lite` fence as-is.

## Data and Layers

A chart can define data once and draw several **layers** over it — a
smooth curve through the points, the points themselves, and a fitted
trend line, for example. The `datasets` key names a table that each
layer refers to with `data: { "name": ... }`, and transforms like
`regression` compute the fit in the renderer:

````
```vega-lite
{
  "datasets": {
    "obs": [
      {"x": 0, "y": 25}, {"x": 1, "y": 31}, {"x": 2, "y": 38},
      {"x": 3, "y": 33}, {"x": 4, "y": 40}, {"x": 5, "y": 46}
    ]
  },
  "layer": [
    {
      "data": { "name": "obs" },
      "mark": { "type": "line", "interpolate": "monotone", "stroke": "steelblue", "strokeWidth": 2 },
      "encoding": {
        "x": { "field": "x", "type": "quantitative", "title": "x (samples)" },
        "y": { "field": "y", "type": "quantitative", "title": "y = f(x)" }
      }
    },
    {
      "data": { "name": "obs" },
      "mark": { "type": "point", "filled": true, "size": 40 },
      "encoding": {
        "x": { "field": "x", "type": "quantitative" },
        "y": { "field": "y", "type": "quantitative" }
      }
    },
    {
      "data": { "name": "obs" },
      "transform": [{ "regression": "y", "on": "x", "method": "linear" }],
      "mark": { "type": "line", "stroke": "firebrick", "strokeDash": [6, 4] },
      "encoding": {
        "x": { "field": "x", "type": "quantitative" },
        "y": { "field": "y", "type": "quantitative" }
      }
    }
  ],
  "width": 420,
  "height": 240,
  "title": "Curve, points and trend line"
}
```
````

```vega-lite
{
  "datasets": {
    "obs": [
      {"x": 0, "y": 25}, {"x": 1, "y": 31}, {"x": 2, "y": 38},
      {"x": 3, "y": 33}, {"x": 4, "y": 40}, {"x": 5, "y": 46}
    ]
  },
  "layer": [
    {
      "data": { "name": "obs" },
      "mark": { "type": "line", "interpolate": "monotone", "stroke": "steelblue", "strokeWidth": 2 },
      "encoding": {
        "x": { "field": "x", "type": "quantitative", "title": "x (samples)" },
        "y": { "field": "y", "type": "quantitative", "title": "y = f(x)" }
      }
    },
    {
      "data": { "name": "obs" },
      "mark": { "type": "point", "filled": true, "size": 40 },
      "encoding": {
        "x": { "field": "x", "type": "quantitative" },
        "y": { "field": "y", "type": "quantitative" }
      }
    },
    {
      "data": { "name": "obs" },
      "transform": [{ "regression": "y", "on": "x", "method": "linear" }],
      "mark": { "type": "line", "stroke": "firebrick", "strokeDash": [6, 4] },
      "encoding": {
        "x": { "field": "x", "type": "quantitative" },
        "y": { "field": "y", "type": "quantitative" }
      }
    }
  ],
  "width": 420,
  "height": 240,
  "title": "Curve, points and trend line"
}
```

Each layer keeps its own `mark`, `data` reference and `transform` — the
smooth-curve look is one layer's `interpolate`, not a property of the
whole chart. Other transforms (`loess`, `calculate`, `filter`,
`aggregate`, `window`, …) work the same way.

## Settings

Vega-Lite rendering has two separate configuration layers:

- **Viewditor host options** control the outer chart host: alignment,
  display scale, width fitting, and the color theme.
- **The Vega-Lite spec itself** controls the chart: size (`width`,
  `height`, `autosize`), marks, colors, fonts, legends — its
  `encoding` and `config` keys.

Viewditor host options can be set per block with fence attributes or
positionally with standalone HTML comment directives.

### All Settable Attributes

| Attribute    | Type    | Default  | Values                    | Description                                   |
| ------------ | ------- | -------- | ------------------------- | --------------------------------------------- |
| `align`      | string  | `center` | `left`, `center`, `right` | Horizontal alignment of the chart block       |
| `scale`      | number  | `1`      | 0.25-4                    | Display-size multiplier (`1.5` = 150%)        |
| `fitToWidth` | boolean | `true`   | `true`, `false`           | Scale down to the viewer width (`false` keeps the spec's size, scrollable) |
| `theme`      | string  | `auto`   | `auto`, `light`, `dark`   | Color theme (`auto` follows the app dark/light theme) |

Every option is demonstrated below: `scale` in [Scaling](#scaling),
`align` in [Alignment](#alignment), `fitToWidth` in
[Scaling vs Scrolling](#scaling-vs-scrolling), and `theme` in
[Theme Behavior](#theme-behavior).

### Fence Attributes (per-block)

Fence attributes are placed in `{...}` after the `vega-lite` language
identifier. They apply only to that block.

````
```vega-lite {align=left scale=1.5 theme=dark}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```
````

```vega-lite {align=left scale=1.5 theme=dark}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```

### HTML Comment Directives (document-level)

Directives are standalone HTML comments placed on their own line. Their
settings become effective from that position forward, until changed by
another directive or the end of the file. Each directive changes only
the keys it names; omitted keys keep their previous values.

```markdown
<!-- vega-lite: align=left scale=1.5 -->
<!-- vega-lite: !scale -->
```

The second directive resets `scale` to its default; `align=left` remains
in effect. `!key` resets any attribute to its default.

### Scoping

How directives and fence attributes interact:

- **Document directives** (`<!-- vega-lite: ... -->`) apply to
  `vega-lite` fences after their position.
- **Fence attributes** (`` ```vega-lite {...} ``) override the effective
  directive values for that block only.
- A fence override does not change the directive state used by later
  blocks.

#### Example

A document sets `align=left` and `scale=1.5`, then one block overrides
only `align`. A later directive changes only `scale`, so `align=left`
persists:

````
```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```
````

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```

````markdown
<!-- vega-lite: align=left scale=1.5 -->

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```
````

<!-- vega-lite: align=left scale=1.5 -->

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```

````markdown
```vega-lite {align=right}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```
````

```vega-lite {align=right}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```

````markdown
<!-- vega-lite: scale=0.75 -->

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```
````

<!-- vega-lite: scale=0.75 -->

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 220,
  "height": 140
}
```

Set back to default values for later charts:

```markdown
<!-- vega-lite: !scale !align -->
```

<!-- vega-lite: !scale !align -->

| Chart  | Effective options                     | Source                            |
| ------ | ------------------------------------- | --------------------------------- |
| First  | `align=center`, `scale=1`             | Default                           |
| Second | `align=left`, `scale=1.5`             | First directive                   |
| Third  | `align=right`, `scale=1.5`            | Directive + fence override        |
| Fourth | `align=left`, `scale=0.75`            | Later directive; `align` persists |

The fenced block does not affect surrounding charts; it overrides only
its own block.

## Scaling

`scale` is a pure size multiplier on the chart's own `width`/`height`:
`scale=1` (default) draws at 100%, `scale=1.5` at 150%. Scaling is
vector — the chart stays crisp at every size in the viewer and in every
export.

````
```vega-lite {scale=0.75}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "bar", "color": "slateblue" },
  "encoding": {
    "x": { "field": "x", "type": "nominal", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```
````

```vega-lite {scale=0.75}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "bar", "color": "slateblue" },
  "encoding": {
    "x": { "field": "x", "type": "nominal", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```

````
```vega-lite {scale=1.5}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "bar", "color": "slateblue" },
  "encoding": {
    "x": { "field": "x", "type": "nominal", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```
````

```vega-lite {scale=1.5}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "bar", "color": "slateblue" },
  "encoding": {
    "x": { "field": "x", "type": "nominal", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```

## Alignment

`align` positions the chart block horizontally: `left`, `center`
(default), or `right`. It is most visible on charts that are narrower
than the document column.

````
```vega-lite {align=left}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```
````

```vega-lite {align=left}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```

````
```vega-lite {align=right}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```
````

```vega-lite {align=right}
{
  "data": { "values": [{"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "x" },
    "y": { "field": "y", "type": "quantitative", "title": "y" }
  },
  "width": 240,
  "height": 150
}
```

## Scaling vs Scrolling

What happens when a chart is wider than the viewer column is controlled
by `fitToWidth`:

- **`fitToWidth=true`** (default) - the chart scales down to the viewer
  column and back up on wider windows. Nothing is clipped, but very
  wide charts may become small.
- **`fitToWidth=false`** - the chart keeps the spec's own `width`/
  `height` and uses horizontal scrolling when it exceeds the column.
  Alignment still positions narrower charts.

This 1400 px wide chart scrolls (drag the scrollbar below it):

````
```vega-lite {fitToWidth=false align=left}
{
  "data": {
    "values": [
      {"date": "2025-01-01", "users": 120}, {"date": "2025-02-01", "users": 165},
      {"date": "2025-03-01", "users": 210}, {"date": "2025-04-01", "users": 195},
      {"date": "2025-05-01", "users": 260}, {"date": "2025-06-01", "users": 305},
      {"date": "2025-07-01", "users": 330}, {"date": "2025-08-01", "users": 318},
      {"date": "2025-09-01", "users": 360}, {"date": "2025-10-01", "users": 402},
      {"date": "2025-11-01", "users": 430}, {"date": "2025-12-01", "users": 470}
    ]
  },
  "mark": { "type": "line", "point": true, "interpolate": "monotone", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "date", "type": "temporal", "title": "Month" },
    "y": { "field": "users", "type": "quantitative", "title": "Active users" }
  },
  "width": 1400,
  "height": 220,
  "title": "Monthly active users (full year, 1400 px wide)"
}
```
````

```vega-lite {fitToWidth=false align=left}
{
  "data": {
    "values": [
      {"date": "2025-01-01", "users": 120}, {"date": "2025-02-01", "users": 165},
      {"date": "2025-03-01", "users": 210}, {"date": "2025-04-01", "users": 195},
      {"date": "2025-05-01", "users": 260}, {"date": "2025-06-01", "users": 305},
      {"date": "2025-07-01", "users": 330}, {"date": "2025-08-01", "users": 318},
      {"date": "2025-09-01", "users": 360}, {"date": "2025-10-01", "users": 402},
      {"date": "2025-11-01", "users": 430}, {"date": "2025-12-01", "users": 470}
    ]
  },
  "mark": { "type": "line", "point": true, "interpolate": "monotone", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "date", "type": "temporal", "title": "Month" },
    "y": { "field": "users", "type": "quantitative", "title": "Active users" }
  },
  "width": 1400,
  "height": 220,
  "title": "Monthly active users (full year, 1400 px wide)"
}
```

Print and exports clamp wide charts to the page width — there is no
scroll container on paper.

## Theme Behavior

The `theme` option has two kinds of value, exactly like Mermaid's:
**adaptive voices** that follow the app theme, and **fixed themes** that are
self-contained.

- `theme=quiet` (the default) and `theme=tinted` derive everything from the
  active app theme: axis, legend and label colors from its text tokens, the
  chart background transparent so the document background shows through, and
  series and ramp colors from its `--accent` (see
  [Custom Themes](CustomThemes.md#chart-series-colors)). `quiet` is
  theme-tinted grays throughout — Tufte's "light gray vs dark gray when it
  does the job" — and `tinted` adds muted accent-family hues. `theme=auto` is
  accepted as a deprecated alias for `quiet`.
- `theme=paper`, `charcoal`, `mono`, `mono-dark`, `pine`, `pine-dark`,
  `ocean`, `ocean-dark`, `warm`, `warm-dark`, `nord-light`, `nord`,
  `github-light` or `github-dark` pins a **self-contained** fixed theme: its
  own palette plus its own background, identical in every app theme and in
  every export. `theme=light` is an alias for `paper`, `theme=dark` for
  `charcoal`.

Series colors follow the palette band that fits the chart: pies and
text-carrying cell grids get page-polarity fills so text on them stays
readable, while bars, lines and points get middle-contrast marks.
Sequential, ordinal and diverging encodings ride the same theme's ramps.
Custom themes can steer the series slots explicitly with
`--diagram-category-1` … `--diagram-category-8` or
`--diagram-category-scheme` on `#viewer-content`; anything set in the
chart's own `config` still wins per key.

The same chart, pinned to each theme:

````
```vega-lite {theme=light}
{
  "data": {
    "values": [
      {"quarter": "Q1", "sales": 120},
      {"quarter": "Q2", "sales": 155},
      {"quarter": "Q3", "sales": 142},
      {"quarter": "Q4", "sales": 190}
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" }
  },
  "width": 300,
  "height": 180,
  "title": "theme=light"
}
```
````

```vega-lite {theme=light}
{
  "data": {
    "values": [
      {"quarter": "Q1", "sales": 120},
      {"quarter": "Q2", "sales": 155},
      {"quarter": "Q3", "sales": 142},
      {"quarter": "Q4", "sales": 190}
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" }
  },
  "width": 300,
  "height": 180,
  "title": "theme=light"
}
```

````
```vega-lite {theme=dark}
{
  "data": {
    "values": [
      {"quarter": "Q1", "sales": 120},
      {"quarter": "Q2", "sales": 155},
      {"quarter": "Q3", "sales": 142},
      {"quarter": "Q4", "sales": 190}
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" }
  },
  "width": 300,
  "height": 180,
  "title": "theme=dark"
}
```
````

```vega-lite {theme=dark}
{
  "data": {
    "values": [
      {"quarter": "Q1", "sales": 120},
      {"quarter": "Q2", "sales": 155},
      {"quarter": "Q3", "sales": 142},
      {"quarter": "Q4", "sales": 190}
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Quarter", "axis": { "labelAngle": 0 } },
    "y": { "field": "sales", "type": "quantitative", "title": "Sales (k$)" }
  },
  "width": 300,
  "height": 180,
  "title": "theme=dark"
}
```

Export note: exports use a neutral light look unless a theme is
explicitly pinned — a `theme=light`/`theme=dark` chart keeps its pinned
look in every export.

## Math in Labels

`$…$` and `$$…$$` inside single-line labels (axis titles, tick labels,
legend labels, `text` marks) are rendered as KaTeX math, rasterized to
crisp images that match the label color:

````
```vega-lite
{
  "data": { "values": [{"t": "0", "v": 0}, {"t": "π/2", "v": 1}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "t", "type": "nominal", "title": "$x$ (radians)" },
    "y": { "field": "v", "type": "quantitative", "title": "$f(x) = \\sin x$" }
  },
  "width": 320,
  "height": 180,
  "title": "KaTeX labels"
}
```
````

```vega-lite
{
  "data": { "values": [{"t": "0", "v": 0}, {"t": "π/2", "v": 1}] },
  "mark": { "type": "line", "point": true },
  "encoding": {
    "x": { "field": "t", "type": "nominal", "title": "$x$ (radians)" },
    "y": { "field": "v", "type": "quantitative", "title": "$f(x) = \\sin x$" }
  },
  "width": 320,
  "height": 180,
  "title": "KaTeX labels"
}
```

Notes:

- Mixed text and math (`$x$ (samples)`) works.
- Prices like `$5` are never treated as math.
- Multi-line labels are kept as plain text.
- Remember JSON escaping: a LaTeX backslash is written `\\` in the spec,
  so `\sin` becomes `\\sin`.

## Image Marks

`image` marks follow the same policy as markdown images: `https:` and
`data:` URLs are used as-is, and local file paths are resolved relative
to the document (and embedded into exports, so the exported file is
self-contained). A file that cannot be read shows a warning under the
chart and in the export warnings.

An example (not rendered here — it needs `logo.png` next to the
document):

````
```vega-lite
{
  "data": { "values": [{"x": 10, "y": 10}] },
  "mark": { "type": "image", "url": "logo.png", "width": 64, "height": 64 },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "scale": { "domain": [0, 20] }, "title": "x" },
    "y": { "field": "y", "type": "quantitative", "scale": { "domain": [0, 20] }, "title": "y" }
  },
  "width": 300,
  "height": 120,
  "title": "Image mark"
}
```
````

## Data Policy

Vega-Lite itself can load data from files and the web with `data.url`.
Markdown Viewditor deliberately disables that: charts are
**self-contained** — only inline data (`data.values`, and inline
generators like `sequence`) renders. Any `data.url` source is rejected
with an "inline data only" error, wherever it appears in the spec (top
level, layers, facets, concats, repeats). Documents render identically
offline, and opening a document never fetches from the network.

````
```vega-lite
{
  "data": { "url": "https://example.com/sales.json" },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal" },
    "y": { "field": "sales", "type": "quantitative" }
  },
  "width": 320,
  "height": 200
}
```
````

```vega-lite
{
  "data": { "url": "https://example.com/sales.json" },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal" },
    "y": { "field": "sales", "type": "quantitative" }
  },
  "width": 320,
  "height": 200
}
```

## Invalid Specs

A spec that is not valid JSON renders as a red error block with the
escaped source and a short message (with line/column for JSON errors).
One broken block never affects the rest of the document.

````
```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}] },
  "mark": "line"
  "encoding": { ... }
}
```
````

```vega-lite
{
  "data": { "values": [{"x": 1, "y": 2}] },
  "mark": "line"
  "encoding": { ... }
}
```

## Showing the Source

Add the `{source}` attribute (or `{source=true}`) to show a chart's
**specification** instead of rendering it — highlighted as JSON:

```vega-lite {source}
{ "mark": "point", "title": "My chart" }
```

Set it for every following chart with `<!-- vega-lite: source=true -->`;
`<!-- vega-lite: !source -->` turns it off again. Without the attribute the
fence renders as usual; a plain ` ```json ` fence or a four-backtick outer
fence does the same thing.

## Export

Charts export everywhere as vector SVG: HTML and PDF inline them
directly; ODT and DOCX embed them as images. Exports use a neutral
light look unless a theme is explicitly pinned. Local images inside
charts are embedded, so exported files have no external dependencies.

| Format | Behavior                                                                                                                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------- |
| HTML   | Charts are inline vector SVG — fully self-contained                                                                         |
| PDF    | Vector SVG — prints cleanly at any resolution. Charts wider than the page content width are scaled down to fit it; charts are never split across pages |
| ODT    | Charts embedded as vector SVG; the shared "SVG images & Mermaid diagrams" → "Rasterize as PNG images" option converts them to PNG. On render failure the source is kept as a code block |
| DOCX   | Charts embedded as PNG images by default (the safe Word-compatible mode); the opt-in "Keep vector SVG (PNG fallback for older viewers)" toggle embeds vector SVG with a PNG fallback for older Word versions |

### Download as PNG

Hover over a rendered chart (or tap it on a touch screen) and click the download chip in its top-right corner to save a PNG. Choose a resolution (`1×`–`4×`) and whether to keep the background transparent; the default follows the selected app theme including its background, and the choices are remembered. Error blocks and `{source}` views have no download chip.

## Reference

- [Vega-Lite documentation](https://vega.github.io/vega-lite/docs/)
- [Example gallery](https://vega.github.io/vega-lite/examples/) — every
  chart there can be pasted into a `vega-lite` fence as-is
- [Online editor](https://vega.github.io/vega-editor/) for experimenting
  with specs
