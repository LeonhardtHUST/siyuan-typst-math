from pathlib import Path
from hashlib import sha256
import json, xml.etree.ElementTree as ET
import pymupdf as fitz

s = Path(__file__).resolve().parent
r = s.parent / 'e502-wasm-range-resume' / 'pdfs'
n = s.parent.parent / 'docs/engineering/evidence/E5-02/native-pdf-range-diagnostics-20261203/outputs'

def inspect(path):
    b=path.read_bytes()
    with fitz.open(stream=b,filetype='pdf') as d:
        assert not d.is_repaired
        assert d.xref_get_key(d.pdf_catalog(),'Pages/Count') == ('int', str(len(d)))
        xmp=ET.fromstring(d.get_xml_metadata())
        keys={e.tag.rsplit('}',1)[-1]:e.text for e in xmp.iter()}
        assert keys['NPages']==str(len(d))
        pages=[]
        for p in d:
            pages.append(dict(text=p.get_text(), box=tuple(p.mediabox), crop=tuple(p.cropbox), label=p.get_label(), draws=len(p.get_drawings()), images=len(p.get_image_info()), pix=sha256(p.get_pixmap().samples).hexdigest(), links=[(l['kind'],l.get('page'),l.get('nameddest')) for l in p.get_links()]))
        return dict(sha=sha256(b).hexdigest(), pages=pages, info={k:d.metadata[k] for k in ['title','author','subject','keywords','creationDate','modDate']}, xmpDates=[keys.get(k) for k in ['CreateDate','ModifyDate']], embedded=d.embfile_names())

a,b = (inspect(s/f'{name}.pdf') for name in ['full','range'])
assert [p['text'].strip() for p in b['pages']] == ['Retained Two','Retained Three']
subset_diffs = [{k:[p[k],q[k]] for k in p if p[k]!=q[k]} for p,q in zip(a['pages'][1:],b['pages'])]
assert all(set(d)<= {'label'} for d in subset_diffs), subset_diffs
assert a['info']==b['info'] and not any(b['xmpDates'])
print(json.dumps(dict(reader=fitz.VersionBind,independent=b,subsetDifferences=subset_diffs)))

pairs = [('preset-full','preset-full'),('preset-range-2-3','preset-range-2-3'),('none-range-2-3','none-range-2-3'),('auto-fixed-range-2-3','auto-range-2-3'),('warning-range-f3','warning-range-2-3'),('preset-full-embedded','preset-full-embedded')]
for w,native in pairs:
    a,b = inspect(r/f'{w}.pdf'),inspect(n/f'{native}.pdf')
    differences=[k for k in a if k not in ['sha','pages'] and a[k]!=b[k]]
    assert len(a['pages'])==len(b['pages'])
    differences += [f'page-{i+1}:{k}' for i,(p,q) in enumerate(zip(a['pages'],b['pages'])) for k in p if p[k]!=q[k]]
    print(json.dumps(dict(wasm=w,native=native,byteEqual=a['sha']==b['sha'],wasmResult=a,nativeSha=b['sha'], differences=differences)))
    assert not differences, differences
