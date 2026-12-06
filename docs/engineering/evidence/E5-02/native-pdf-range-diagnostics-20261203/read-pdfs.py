"""Read native PDFs independently with the established local PyMuPDF binding."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from xml.etree import ElementTree as ET

import pymupdf

s = Path(__file__).resolve().parent
receipts = json.loads((s/'native-receipts.json').read_text())
ns = {'xmp': 'http://ns.adobe.com/xap/1.0/', 'pages': 'http://ns.adobe.com/xap/1.0/t/pg/'}
markers = ['E502 ALPHA OMITTED', 'E502 BETA RETAINED', 'E502 GAMMA RETAINED']
boxes = [(0, 0, 300, 380), (0, 0, 360, 440), (0, 0, 420, 340)]
files = {}
for name, receipt in receipts.items():
    path = s/'outputs'/f'{name}.pdf'
    if not receipt['pdf']:
        assert not path.exists(), name
        continue
    indices = (2,) if name.endswith('3-3') else (1, 2) if (
        name.endswith('2-3') or name == 'auto-range-now') else (0, 1, 2)
    with pymupdf.open(path) as d:
        assert d.is_pdf and not d.is_repaired and d.page_count == len(indices), name
        _, pages_ref = d.xref_get_key(d.pdf_catalog(), 'Pages')
        count = d.xref_get_key(int(pages_ref.split()[0]), 'Count')
        xmp = ET.fromstring(d.get_xml_metadata())
        xmp_count = xmp.findtext('.//pages:NPages', namespaces=ns)
        assert count == ('int', str(len(indices))) and xmp_count == count[1], name
        assert [d.load_page(i).get_text().splitlines()[0] for i in range(d.page_count)] == [
            markers[i] for i in indices], name
        assert [tuple(p.mediabox) for p in d] == [boxes[i] for i in indices], name
        assert [tuple(p.cropbox) for p in d] == [boxes[i] for i in indices], name
        if 1 in indices:
            beta = d.load_page(indices.index(1))
            assert '中文第二' in beta.get_text() and len(beta.get_drawings()) == len(beta.get_image_info()) == 1
        if 2 in indices:
            gamma = d.load_page(indices.index(2))
            assert '中文第三' in gamma.get_text() and gamma.get_label() == 'P-III'
        assert d.metadata['title'] == 'E502 synthetic document-wide title', name
        assert d.metadata['author'] == 'Synthetic Author A, Synthetic Author B', name
        assert d.metadata['subject'] == 'E502 document-wide description', name
        assert d.metadata['keywords'] == 'synthetic, range-check', name
        attachments = d.embfile_names()
        assert attachments == (['synthetic-payload.txt'] if name.endswith('-embedded') else []), name
        if attachments:
            assert d.embfile_get(attachments[0]) == (s/'fixtures'/attachments[0]).read_bytes(), name
        info_ref = int(d.xref_get_key(-1, 'Info')[1].split()[0])
        dates = dict(info_creation=d.xref_get_key(info_ref, 'CreationDate'),
                     info_modified=d.xref_get_key(info_ref, 'ModDate'),
                     xmp_creation=xmp.findtext('.//xmp:CreateDate', namespaces=ns),
                     xmp_modified=xmp.findtext('.//xmp:ModifyDate', namespaces=ns))
        assert dates['info_creation'] == dates['info_modified'], name
        assert dates['xmp_creation'] == dates['xmp_modified'], name
        if name.startswith('none-') or name == 'auto-writer-no-timestamp':
            assert dates['info_creation'] == ('null', 'null') and dates['xmp_creation'] is None, name
        elif name.startswith(('preset-', 'warning-')):
            assert dates['info_creation'] == ('string', 'D:20260102') and dates['xmp_creation'] == '2026-01-02', name
        elif name.endswith('-now'):
            actual = datetime.strptime(dates['info_creation'][1], 'D:%Y%m%d%H%M%SZ').replace(tzinfo=timezone.utc)
            start, end = receipt['utc_window']
            assert start <= actual.timestamp() <= end, (name, start, actual, end)
            assert dates['xmp_creation'] == actual.isoformat().replace('+00:00', 'Z'), name
        else:
            assert dates['info_creation'] == ('string', 'D:20230102030405Z'), name
            assert dates['xmp_creation'] == '2023-01-02T03:04:05Z', name
        files[name] = dict(sha256=hashlib.sha256(path.read_bytes()).hexdigest(), pages=d.page_count,
                           xmp_npages=int(xmp_count), markers=[markers[i] for i in indices],
                           repaired=d.is_repaired, dates=dates, attachments=attachments)

for layout in ('auto', 'preset', 'none'):
    assert files[f'{layout}-full-fixed']['dates'] == files[f'{layout}-range-2-3']['dates'], layout
    assert files[f'{layout}-full-fixed']['sha256'] == files[f'{layout}-range-1-3']['sha256'], layout
assert files['preset-full']['sha256'] == files['preset-writer-control']['sha256']
print(json.dumps(dict(reader={'PyMuPDF': pymupdf.VersionBind, 'MuPDF': pymupdf.VersionFitz},
                      files=files, exit=0), indent=2))
