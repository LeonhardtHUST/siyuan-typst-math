#!/usr/bin/env python3
"""Compare the three known warning-smoke fixtures; not a general SVG sanitizer."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as xml

if len(sys.argv) != 4:
    raise SystemExit("usage: compare-typst-rc3-warning-svgs.py PUBLISHED BASELINE PATCHED")
paths = [Path(s) for s in sys.argv[1:]]
reports = [json.loads(path.read_text()) for path in paths]
assert [r["variant"] for r in reports] == ["published", "baseline", "patched"]
svg = "{http://www.w3.org/2000/svg}"
xlink = "{http://www.w3.org/1999/xlink}href"

def canonical(text):
    root = xml.fromstring(text)
    assert root.tag == svg + "svg"
    ids = {}
    for defs in root.iter(svg + "defs"):
        for glyph in defs:
            assert glyph.tag == svg + "path" and not len(glyph) and glyph.get("class") == "outline_glyph"
            old = glyph.attrib.pop("id")
            assert old and old not in ids
            new = sha256(xml.canonicalize(xml.tostring(glyph, encoding="unicode")).encode()).hexdigest()
            assert new not in ids.values()
            ids[old] = new
            glyph.set("id", new)
        defs[:] = sorted(defs, key=lambda element: element.get("id"))
    for element in root.iter():
        # Opaque SDK metadata, not SVG paint or style information.
        element.attrib.pop("data-tid", None)
        for key in ("href", xlink):
            if key in element.attrib:
                href = element.get(key)
                assert element.tag == svg + "use" and href.startswith("#") and href[1:] in ids
                element.set(key, "#" + ids[href[1:]])
    return xml.canonicalize(xml.tostring(root, encoding="unicode"))

comparison = {}
for name in ("warning", "inlineQuery", "clean", "deadBranch"):
    cases = [r["results"][name] for r in reports]
    for case in cases:
        assert sha256(case["svgSource"].encode()).hexdigest() == case["svg"]["sha256"]
        assert case["pages"] == cases[0]["pages"]
    keys = {canonical(case["svgSource"]) for case in cases}
    assert len(keys) == 1, name
    comparison[name] = {"canonicalSha256": sha256(keys.pop().encode()).hexdigest(),
                        "inputSvgHashes": [case["svg"]["sha256"] for case in cases], "pages": cases[0]["pages"]}
print(json.dumps(comparison, indent=2))
