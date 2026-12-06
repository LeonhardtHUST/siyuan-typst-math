//! Synthetic native evidence only; never invokes the wasm-bindgen wrapper.
use std::{env, fs, io::Write, path::PathBuf, process::ExitCode};

use reflexo_typst::{
    pdf_range::PdfRange,
    task::ExportPdfTask,
    time::{utc_now, ToUtcDateTime},
    world::config::CompileOpts,
    EntryOpts, ExportComputation, PdfExport, TypstSystemUniverse,
};
use typst::{diag::Severity, foundations::IntoValue};
use typst_pdf::PdfOptions;

// 2023-01-02T03:04:05Z, deliberately distinct from the preset date.
const FIXED: i64 = 1672628645;

fn run(args: &[String]) -> Result<(), String> {
    let [fixtures, font, embed, mode, first, last, date, warn, output] = args else {
        return Err("usage: FIXTURES FONT EMBED MODE FIRST LAST DATE WARN OUTPUT".into());
    };
    let range = if matches!(mode.as_str(), "range" | "range-now") {
        Some(PdfRange::new(
            first.parse::<f64>().map_err(|_| "invalid first")?,
            last.parse::<f64>().map_err(|_| "invalid last")?,
        )?)
    } else {
        None
    };
    let verse = TypstSystemUniverse::new(CompileOpts {
        entry: EntryOpts::new_rooted(PathBuf::from(fixtures), Some("synthetic.typ".into())),
        inputs: [("embed", embed), ("date", date), ("warn", warn)]
            .into_iter()
            .map(|(key, value)| (key.into(), value.as_str().into_value()))
            .collect(),
        font_paths: vec![font.into()],
        no_system_fonts: true,
        ..Default::default()
    })
    .map_err(|e| format!("{e:?}"))?;
    let graph = verse.computation();
    let mut compile_calls = 0;
    let compiled = {
        compile_calls += 1;
        graph.compile()
    };
    eprintln!("compile_calls={compile_calls}");
    let (doc, warnings) = (compiled.output.map_err(|e| format!("{e:?}"))?, compiled.warnings);
    eprintln!("layout_pages={} warning_count={} warnings={warnings:?}", doc.pages.len(), warnings.len());
    assert_eq!(doc.pages.len(), 3);
    if warn == "yes" {
        assert_eq!(warnings.len(), 1);
        assert_eq!(warnings[0].severity, Severity::Warning);
        assert!(warnings[0].message.contains("the `path` function is deprecated"));
    } else {
        assert!(warnings.is_empty());
    }
    let before = utc_now().unix_timestamp();
    let mut clock_calls = 0;
    let bytes = match mode.as_str() {
        "range" => range.unwrap().write_with_clock(&doc, || {
            clock_calls += 1;
            FIXED.to_utc_datetime().unwrap()
        }).map_err(|e| format!("{e:?}")),
        "range-now" => range.unwrap().write(&doc).map_err(|e| format!("{e:?}")),
        "full-fixed" | "full" => PdfExport::run(&graph, &doc, &ExportPdfTask {
            creation_timestamp: (mode == "full-fixed").then_some(FIXED),
            ..ExportPdfTask::default()
        }).map(|bytes| bytes.as_slice().to_vec()).map_err(|e| format!("{e:?}")),
        // Baseline for an explicit date: raw writer with the pre-parity range
        // options' timestamp default; full `PdfExport` must remain equivalent.
        "writer-control" => typst_pdf::pdf(&doc, &PdfOptions::default())
            .map_err(|e| format!("{e:?}")),
        _ => return Err("unknown mode".into()),
    };
    let after = utc_now().unix_timestamp();
    eprintln!("utc_window={before}..{after} injected_clock_calls={clock_calls}");
    assert_eq!(clock_calls, usize::from(mode == "range" && bytes.is_ok()));
    let bytes = bytes?;
    assert!(bytes.starts_with(b"%PDF-1."));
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
