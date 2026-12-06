//! Isolated PDF page-range experiment; the default PDF task is untouched.

use std::num::NonZeroUsize;

use typst::diag::{bail, SourceResult};
use typst::foundations::NativeElement;
use typst::layout::{PageRanges, PagedDocument};
use typst::pdf::EmbedElem;
use typst::syntax::Span;
use typst_pdf::{PdfOptions, Timestamp};

use crate::time::{self, UtcDateTime};

/// Validated shape of a closed, 1-based physical-page range.
#[derive(Debug, Clone, Copy)]
pub struct PdfRange {
    first: NonZeroUsize,
    last: NonZeroUsize,
}

impl PdfRange {
    /// Validate numeric inputs before layout, without rounding or JS ToUint32.
    pub fn new(first: f64, last: f64) -> Result<Self, &'static str> {
        fn index(x: f64) -> Option<NonZeroUsize> {
            if (1.0..=f64::from(u32::MAX)).contains(&x) && x.fract() == 0.0 {
                NonZeroUsize::new(x as usize)
            } else {
                None
            }
        }
        let first = index(first).ok_or("first must be a positive u32 integer")?;
        let last = index(last).ok_or("last must be a positive u32 integer")?;
        if first > last {
            return Err("first must not exceed last");
        }
        Ok(Self { first, last })
    }

    /// Check the intact layout and invoke the pinned PDF writer only on success.
    pub fn write(self, doc: &PagedDocument) -> SourceResult<Vec<u8>> {
        self.write_with_clock(doc, time::utc_now)
    }

    /// Like `write`, using an injected UTC clock for reproducible native checks.
    pub fn write_with_clock(
        self,
        doc: &PagedDocument,
        utc_now: impl FnOnce() -> UtcDateTime,
    ) -> SourceResult<Vec<u8>> {
        if self.last.get() > doc.pages.len() {
            bail!(Span::detached(), "last page exceeds the document page count");
        }
        // Same document-wide query as typst-pdf's write_embedded_files. Even
        // embeds on omitted pages would otherwise be copied into the PDF catalog.
        if let Some(elem) = doc.introspector.query(&EmbedElem::elem().select()).first() {
            bail!(elem.span(), "PDF range export does not support embedded files");
        }
        typst_pdf::pdf(
            doc,
            &PdfOptions {
                // Same UTC clock/conversion as the default Tinymist PdfExport.
                // Let the writer resolve document(date: auto / explicit / none).
                timestamp: Some(Timestamp::new_utc(time::to_typst_time(utc_now()))),
                page_ranges: Some(PageRanges::new(vec![Some(self.first)..=Some(self.last)])),
                ..PdfOptions::default()
            },
        )
    }
}
