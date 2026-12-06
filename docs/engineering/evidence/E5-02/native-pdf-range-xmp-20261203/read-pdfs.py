"""Independent reader checks; uses already locally cached PyMuPDF, not Typst."""
import hashlib
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

import pymupdf as mupdf

root = Path(__file__).resolve().parent
cases = {
    'full': (0, 1, 2), 'range-2-3': (1, 2), 'range-3-3': (2,),
    'range-1-3': (0, 1, 2), 'full-embedded': (0, 1, 2),
    'unguarded-range-embedded': (1, 2),
}
archive = Path(sys.argv[1]).resolve(strict=True)
markers = ['E502 ALPHA OMITTED', 'E502 BETA RETAINED', 'E502 GAMMA RETAINED']
boxes = [[0,0,300,380], [0,0,360,440], [0,0,420,340]]
short_names = ['alpha', 'beta', 'gamma']
link_targets = [[], [2,0], [1]]
sha = lambda data: hashlib.sha256(data).hexdigest()
payload = (root/'fixtures/synthetic-payload.txt').read_bytes()
report = dict(reader={'binding': mupdf.VersionBind, 'mupdf': mupdf.VersionFitz, 'python': sys.version,
                      'module': mupdf.__file__}, files={})
ns = {'pg': 'http://ns.adobe.com/xap/1.0/t/pg/', 'dc': 'http://purl.org/dc/elements/1.1/',
      'mm': 'http://ns.adobe.com/xap/1.0/mm/', 'pdf': 'http://ns.adobe.com/pdf/1.3/',
      'xmp': 'http://ns.adobe.com/xap/1.0/', 'rdf': 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'}
for case, source_indices in cases.items():
    path = root/'outputs'/f'{case}.pdf'
    subset = len(source_indices) != 3
    with mupdf.open(path) as d:
        assert d.is_pdf and not d.is_repaired and d.page_count == len(source_indices), case
        catalog = d.pdf_catalog()
        kind, ref = d.xref_get_key(catalog, 'Pages')
        assert kind == 'xref', case
        count_kind, count = d.xref_get_key(int(ref.split()[0]), 'Count')
        assert (count_kind, count) == ('int', str(len(source_indices))), case
        assert d.get_toc() == [[1, markers[src], i+1] for i, src in enumerate(source_indices)], case
        assert {name: dest['page'] for name, dest in d.resolve_names().items()} == {
            short_names[src]: i for i, src in enumerate(source_indices)
        }, case
        meta = d.metadata
        assert (meta['title'],meta['author'],meta['subject'],meta['keywords'],meta['creationDate']) == (
            'E502 synthetic document-wide title', 'Synthetic Author A, Synthetic Author B',
            'E502 document-wide description', 'synthetic, range-check', 'D:20260102')
        xml = ET.fromstring(d.get_xml_metadata())
        tags = ['pg:NPages', 'mm:DocumentID', 'mm:InstanceID', 'dc:title/rdf:Alt/rdf:li',
                'dc:description/rdf:Alt/rdf:li', 'dc:creator/rdf:Seq/rdf:li', 'pdf:Keywords', 'xmp:CreateDate']
        xmp = {tag: xml.findtext('.//'+tag, namespaces=ns) for tag in tags}
        assert xmp['pg:NPages'] == count == str(d.page_count), case
        assert [xmp[t] for t in tags[3:7]] == [meta[k] for k in ('title','subject','author','keywords')]
        if subset and case != 'full':
            assert xmp['mm:DocumentID'] == report['files']['full']['xmp']['mm:DocumentID']
            assert xmp['mm:InstanceID'] != report['files']['full']['xmp']['mm:InstanceID']
        embeddings = d.embfile_names()
        assert embeddings == (['synthetic-payload.txt'] if case.endswith('-embedded') else []), case
        attachments = []
        streams = [x for x in range(1, d.xref_length()) if d.xref_get_key(x, 'Type') == ('name', '/EmbeddedFile')]
        assert len(streams) == len(embeddings)
        for name, stream in zip(embeddings, streams):
            content = d.embfile_get(name)
            info = d.embfile_info(name)
            assert content == payload and info['description'] == 'Synthetic omitted page attachment'
            assert d.xref_get_key(catalog, 'Names/EmbeddedFiles')[0] == 'dict'
            assert d.xref_get_key(stream, 'Subtype') == ('name', '/text/plain')
            assert d.xref_stream(stream) == content
            attachments.append(dict(info=info, sha256=sha(content), mime_type='text/plain'))
        if not embeddings:
            assert d.xref_get_key(catalog, 'Names/EmbeddedFiles')[0] == 'null'
        assert d.xref_get_key(catalog, 'AF')[0] == 'null'  # PDF 1.7, not PDF/A-3.
        pages = []
        for p, src in zip(d, source_indices):
            text = p.get_text()
            assert text.startswith(markers[src]), (case, src, text)
            assert sum(marker in text for marker in markers) == 1
            assert list(p.mediabox) == list(p.cropbox) == boxes[src]
            assert p.get_label() == ('P-III' if src == 2 else '2' if src == 1 and subset else '')
            img = p.get_image_info(hashes=True)
            vector = p.get_drawings()
            if src == 1:
                assert '中文第二頁' in text and len(img) == len(vector) == 1
                assert [img[0]['width'], img[0]['height']] == [3, 2]
                assert vector[0]['type'] == 'f' and vector[0]['items'][0][0] == 're'
                assert (vector[0]['rect'].width, vector[0]['rect'].height) == (35, 18)
            else:
                assert img == vector == []
            if src == 2:
                assert '中文第三頁' in text and text.endswith('P-III\n')
            links = p.get_links()
            assert [(link['nameddest'], link['page']) for link in links] == [
                (short_names[target], source_indices.index(target)) for target in link_targets[src] if target in source_indices
            ], (case, src, links)
            annotations = [dict(action=d.xref_get_key(x,'A'), dest=d.xref_get_key(x,'Dest'),
                                subtype=d.xref_get_key(x,'Subtype')) for x, *_ in p.annot_xrefs()]
            assert all(a['subtype'] == ('name', '/Link') for a in annotations)
            assert len(annotations) == len(link_targets[src])
            assert sum(a['action'][0] == a['dest'][0] == 'null' for a in annotations) == len(annotations)-len(links)
            data = dict(boxes={'media': list(p.mediabox), 'crop_effective': list(p.cropbox),
                               'crop_entry': d.xref_get_key(p.xref, 'CropBox')}, label=p.get_label(), text=text,
                        vector=[dict(ops=[x[0] for x in v['items']], box=list(v['rect']), fill=v['fill']) for v in vector],
                        images=[dict(pixels=[v['width'],v['height']], box=list(v['bbox']), digest=v['digest'].hex()) for v in img],
                        links=[dict(name=l['nameddest'], output_index=l['page'], rectangle=list(l['from'])) for l in links],
                        annotations=annotations)
            if case != 'full':
                control = report['files']['full']['pages'][src]
                assert all(data[k] == control[k] for k in ('boxes','text','vector','images')), (case, src)
            pages.append(data)
        report['files'][case] = dict(path=str(path.relative_to(root)), sha256=sha(path.read_bytes()), bytes=path.stat().st_size,
                                    page_tree_count=int(count), reader_page_count=d.page_count,
                                    toc=d.get_toc(), destinations=d.resolve_names(),
                                    page_label_entries=d.get_page_labels(), pages=pages, attachments=attachments,
                                    info=meta, xmp=xmp, is_repaired=d.is_repaired)
    with mupdf.open(archive/f'{case}.pdf') as before:
        kind, ref = before.xref_get_key(before.pdf_catalog(), 'Pages')
        assert kind == 'xref'
        old_kind, old_count = before.xref_get_key(int(ref.split()[0]), 'Count')
        old_xmp = ET.fromstring(before.get_xml_metadata()).findtext('.//pg:NPages', namespaces=ns)
        assert before.is_pdf and not before.is_repaired
        assert (old_kind, old_count, before.page_count, old_xmp) == ('int', count, int(count), '3'), case
    baseline = (archive/f'{case}.pdf').read_bytes()
    actual = path.read_bytes()
    old_tag = b'<xmpTPg:NPages>3</xmpTPg:NPages>'
    new_tag = f'<xmpTPg:NPages>{count}</xmpTPg:NPages>'.encode('ascii')
    assert baseline.count(old_tag) == 1
    assert actual == baseline.replace(old_tag, new_tag, 1), case
    report['files'][case]['archived_control'] = dict(
        path=str(archive/f'{case}.pdf'), sha256=sha(baseline), page_tree_count=int(old_count),
        xmp_npages=int(old_xmp), byte_identical=actual == baseline,
        byte_identical_after_only_npages_replacement=True)
assert (root/'outputs/full.pdf').read_bytes() == (root/'outputs/range-1-3.pdf').read_bytes()
report['all_range_equals_full'] = True
for name in ('guarded-range-embedded', 'guarded-all-embedded'):
    assert not (root/'outputs'/f'{name}.pdf').exists(), name
report['exit'] = 0
print(json.dumps(report, ensure_ascii=False, indent=2))
