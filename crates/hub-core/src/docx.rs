//! Minimal Word (.docx) support: chapters are Word files (the master copy of the
//! chapter text). We only need to (1) create a blank document titled after the
//! chapter and (2) pull its plain text out for search. Editing happens in Word.
use crate::error::{HubError, Result};
use std::io::{Cursor, Read, Write};
use zip::write::SimpleFileOptions;

const CONTENT_TYPES: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>"#;

const RELS: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>"#;

const DOC_RELS: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#;

const STYLES: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="36"/></w:rPr></w:style></w:styles>"#;

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// A blank Word document whose first line is the chapter title (Heading 1),
/// followed by an empty paragraph where typing starts.
pub fn blank_document(title: &str) -> Result<Vec<u8>> {
    let t = xml_escape(title);
    let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ");
    let document = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">{t}</w:t></w:r></w:p><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>"#
    );
    let core = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>{t}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">{now}</dcterms:modified></cp:coreProperties>"#
    );
    let mut buf = Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, body) in [
            ("[Content_Types].xml", CONTENT_TYPES),
            ("_rels/.rels", RELS),
            ("word/_rels/document.xml.rels", DOC_RELS),
            ("word/styles.xml", STYLES),
            ("word/document.xml", document.as_str()),
            ("docProps/core.xml", core.as_str()),
        ] {
            z.start_file(name, opts).map_err(|e| HubError::Invalid(format!("docx: {e}")))?;
            z.write_all(body.as_bytes())?;
        }
        z.finish().map_err(|e| HubError::Invalid(format!("docx: {e}")))?;
    }
    Ok(buf.into_inner())
}

/// Marks the start of a heading paragraph in extracted text.
pub const HEADING_MARK: char = '\u{1E}';
/// Marks a page break (Word's last rendered break or a hard page break).
pub const PAGE_MARK: char = '\u{0C}';

/// Plain text of a .docx (paragraphs separated by newlines), for search.
/// Heading paragraphs start with [`HEADING_MARK`]; page breaks are [`PAGE_MARK`].
pub fn extract_text(bytes: &[u8]) -> Result<String> {
    let mut z = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| HubError::Invalid(format!("Not a Word file: {e}")))?;
    let mut xml = String::new();
    z.by_name("word/document.xml")
        .map_err(|e| HubError::Invalid(format!("Not a Word file: {e}")))?
        .read_to_string(&mut xml)?;
    Ok(document_xml_text(&xml))
}

fn document_xml_text(xml: &str) -> String {
    use quick_xml::events::Event;
    let mut r = quick_xml::Reader::from_str(xml);
    let mut out = String::with_capacity(xml.len() / 4);
    let mut in_text = false;
    loop {
        match r.read_event() {
            // Heading paragraphs (Heading 1-9, Title, or any outline level) start with
            // HEADING_MARK so search can say which section a match sits under.
            Ok(Event::Empty(e)) if e.name().as_ref() == b"w:pStyle" || e.name().as_ref() == b"w:outlineLvl" => {
                let heading = e.name().as_ref() == b"w:outlineLvl"
                    || e.attributes().flatten().any(|a| {
                        a.key.as_ref() == b"w:val" && {
                            let v = String::from_utf8_lossy(&a.value).to_lowercase();
                            v.starts_with("heading") || v == "title" || v.starts_with("berschrift") || v.starts_with("titre")
                        }
                    });
                let para_start = out.rfind('\n').map(|i| i + 1).unwrap_or(0);
                if heading && !out[para_start..].starts_with(HEADING_MARK) {
                    out.insert(para_start, HEADING_MARK);
                }
            }
            // Where Word last broke pages (written on every save) and hard page breaks.
            Ok(Event::Empty(e)) if e.name().as_ref() == b"w:lastRenderedPageBreak" => out.push(PAGE_MARK),
            Ok(Event::Empty(e)) if e.name().as_ref() == b"w:br" && e.attributes().flatten().any(|a| a.key.as_ref() == b"w:type" && a.value.as_ref() == b"page") => out.push(PAGE_MARK),
            Ok(Event::Start(e)) if e.name().as_ref() == b"w:t" => in_text = true,
            Ok(Event::End(e)) if e.name().as_ref() == b"w:t" => in_text = false,
            Ok(Event::End(e)) if e.name().as_ref() == b"w:p" => out.push('\n'),
            Ok(Event::Empty(e)) if e.name().as_ref() == b"w:tab" => out.push('\t'),
            Ok(Event::Empty(e)) if matches!(e.name().as_ref(), b"w:br" | b"w:cr") => out.push('\n'),
            Ok(Event::Text(t)) if in_text => {
                if let Ok(s) = t.unescape() {
                    out.push_str(&s);
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blank_doc_round_trips_text() {
        let b = blank_document("GR/IR & Account Determination").unwrap();
        assert_eq!(&b[..2], b"PK");
        let t = extract_text(&b).unwrap();
        assert_eq!(t.trim().trim_start_matches(HEADING_MARK), "GR/IR & Account Determination");
    }

    #[test]
    fn extracts_paragraphs_and_runs() {
        let xml = r#"<w:document xmlns:w="x"><w:body><w:p><w:r><w:t>OBYC maps </w:t></w:r><w:r><w:t xml:space="preserve">BSX</w:t></w:r></w:p><w:p><w:r><w:t>WRX</w:t><w:tab/><w:t>GBB</w:t></w:r></w:p></w:body></w:document>"#;
        assert_eq!(document_xml_text(xml), "OBYC maps BSX\nWRX\tGBB\n");
        assert!(extract_text(b"not a zip").is_err());
    }

    #[test]
    fn marks_headings_and_page_breaks() {
        let xml = r#"<w:document xmlns:w="x"><w:body><w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>GR/IR</w:t></w:r></w:p><w:p><w:r><w:t>MR11 clears</w:t></w:r></w:p><w:p><w:r><w:lastRenderedPageBreak/><w:t>OBYC</w:t></w:r></w:p></w:body></w:document>"#;
        assert_eq!(document_xml_text(xml), "\u{1E}GR/IR\nMR11 clears\n\u{0C}OBYC\n");
    }
}
