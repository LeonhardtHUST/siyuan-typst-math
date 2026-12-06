#import "@preview/cetz:0.3.4"
#set page(width: auto, height: auto, margin: 6pt)
#cetz.canvas({
  import cetz.draw: *
  line((0, 0), (2, 0), (1, 1.4), (0, 0), stroke: navy)
  circle((1, 0.5), radius: 0.25, fill: orange, stroke: none)
})
