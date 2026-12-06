//! Local native evidence driver, not part of the proposed wasm ABI patch.
use std::{env, fs, io::Write, num::NonZeroUsize, path::Path, process::ExitCode};

use reflexo_typst::pdf_range::PdfRange;
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Dict, IntoValue};
use typst::layout::{PageRanges, PagedDocument};
use typst::syntax::{FileId, Source, VirtualPath};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, World};
use typst_pdf::PdfOptions;

struct FixtureWorld {
    library: LazyHash<Library>,
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
    main: Source,
    image: Bytes,
    payload: Bytes,
}

impl World for FixtureWorld {
    fn library(&self) -> &LazyHash<Library> { &self.library }
    fn book(&self) -> &LazyHash<FontBook> { &self.book }
    fn main(&self) -> FileId { self.main.id() }
    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main() { Ok(self.main.clone()) }
        else { Err(FileError::NotFound(id.vpath().as_rootless_path().into())) }
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        let path = id.vpath().as_rootless_path();
        match (id.package(), path.to_str()) {
            (None, Some("tile.png")) => Ok(self.image.clone()),
            (None, Some("synthetic-payload.txt")) => Ok(self.payload.clone()),
            _ => Err(FileError::NotFound(path.into())),
        }
    }
    fn font(&self, i: usize) -> Option<Font> { self.fonts.get(i).cloned() }
    fn today(&self, _: Option<i64>) -> Option<Datetime> { None }
}

fn run(args: &[String]) -> Result<(), String> {
    let [fixtures, font, embed, mode, first, last, output] = args else {
        return Err("usage: FIXTURES FONT yes|no full|range|unsafe-probe FIRST LAST OUTPUT".into());
    };
    let range = match mode.as_str() {
        "range" => Some(PdfRange::new(
            first.parse::<f64>().map_err(|_| "invalid first")?,
            last.parse::<f64>().map_err(|_| "invalid last")?,
        )?),
        "full" | "unsafe-probe" => None,
        _ => return Err("unknown mode".into()),
    };
    let read = |p: &Path| fs::read(p).map_err(|e| format!("{}: {e}", p.display()));
    let fixtures = Path::new(fixtures);
    let main = Source::new(
        FileId::new(None, VirtualPath::new("synthetic.typ")),
        String::from_utf8(read(&fixtures.join("synthetic.typ"))?).map_err(|e| e.to_string())?,
    );
    let inputs: Dict = [("embed".into(), embed.as_str().into_value())].into_iter().collect();
    let fonts: Vec<_> = Font::iter(Bytes::new(read(Path::new(font))?)).collect();
    let world = FixtureWorld {
        library: LazyHash::new(Library::builder().with_inputs(inputs).build()),
        book: LazyHash::new(FontBook::from_fonts(&fonts)),
        fonts,
        main,
        image: Bytes::new(read(&fixtures.join("tile.png"))?),
        payload: Bytes::new(read(&fixtures.join("synthetic-payload.txt"))?),
    };
    eprintln!("compile_calls=1");
    let compiled = typst::compile::<PagedDocument>(&world);
    let doc = compiled.output.map_err(|e| format!("{e:?}"))?;
    eprintln!("layout_pages={} warnings={:?}", doc.pages.len(), compiled.warnings);
    assert_eq!(doc.pages.len(), 3);
    let bytes = match mode.as_str() {
        "range" => range.unwrap().write(&doc),
        "full" => typst_pdf::pdf(&doc, &PdfOptions::default()),
        // Deliberately skip the guard ONLY for the synthetic negative control.
        "unsafe-probe" => typst_pdf::pdf(&doc, &PdfOptions {
            page_ranges: Some(PageRanges::new(vec![NonZeroUsize::new(2)..=NonZeroUsize::new(3)])),
            ..PdfOptions::default()
        }),
        _ => unreachable!(),
    }.map_err(|e| format!("{e:?}"))?;
    fs::File::options().write(true).create_new(true).open(output)
        .and_then(|mut file| file.write_all(&bytes)).map_err(|e| e.to_string())?;
    println!("wrote {} bytes", bytes.len());
    Ok(())
}

fn main() -> ExitCode {
    match run(&env::args().skip(1).collect::<Vec<_>>()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => { eprintln!("{e}"); ExitCode::from(2) }
    }
}
