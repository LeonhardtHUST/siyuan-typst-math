#let date-mode = sys.inputs.at("date", default: "preset")
#if sys.inputs.at("warn", default: "no") == "yes" {
  let warning-probe = path
}
#set document(
  title: "E502 synthetic document-wide title",
  author: ("Synthetic Author A", "Synthetic Author B"),
  description: "E502 document-wide description",
  keywords: ("synthetic", "range-check"),
  date: if date-mode == "auto" { auto } else if date-mode == "none" { none }
    else { datetime(year: 2026, month: 1, day: 2) },
)
#set text(font: "Noto Serif CJK SC", lang: "zh", size: 12pt)

#page(width: 300pt, height: 380pt, margin: 24pt)[
  = E502 ALPHA OMITTED <alpha>
  Marker removed by 2–3.
  #if sys.inputs.at("embed", default: "no") == "yes" {
    pdf.embed("synthetic-payload.txt", mime-type: "text/plain", description: "Synthetic omitted page attachment")
  }
]

#page(width: 360pt, height: 440pt, margin: 24pt)[
  = E502 BETA RETAINED <beta>
  中文第二頁

  #rect(width: 35pt, height: 18pt, fill: rgb("#087E8B"), stroke: none)
  #image("tile.png", width: 30pt)

  #link(<gamma>)[Jump forward to Gamma]

  #link(<alpha>)[Jump to omitted Alpha]
]

#page(width: 420pt, height: 340pt, margin: 24pt, numbering: "P-I")[
  = E502 GAMMA RETAINED <gamma>
  中文第三頁

  #link(<beta>)[Jump back to Beta]
]
