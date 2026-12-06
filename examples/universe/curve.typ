#import "@preview/lilaq:0.3.0" as lq
#set page(width: auto, height: auto, margin: 6pt)
#let rows = csv("measurements.csv")
#let time = rows.map(row => float(row.at(0)))
#let signal = rows.map(row => float(row.at(1)))
#lq.diagram(
  width: 105pt,
  height: 65pt,
  xlabel: [Time (s)],
  ylabel: [Signal (mV)],
  lq.plot(time, signal),
)
