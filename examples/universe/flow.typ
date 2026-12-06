#import "@preview/fletcher:0.5.8": diagram, node, edge
#set page(width: auto, height: auto, margin: 6pt)
#diagram(
  node((0, 0), [Collect], corner-radius: 3pt),
  edge("-|>"),
  node((1, 0), [Review], corner-radius: 3pt),
  edge("-|>"),
  node((2, 0), [Publish], corner-radius: 3pt),
)
