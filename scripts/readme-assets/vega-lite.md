```vega-lite
{
  "data": {
    "values": [
      {"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4},
      {"x": 4, "y": 7}, {"x": 5, "y": 6}, {"x": 6, "y": 9}
    ]
  },
  "mark": { "type": "line", "point": true, "interpolate": "monotone" },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "Month" },
    "y": { "field": "y", "type": "quantitative", "title": "Signal" }
  },
  "width": 360,
  "height": 220
}
```
