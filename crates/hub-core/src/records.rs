//! Creating records for the other modules from their templates (spec 9.2 - 9.10).
//! Lists and detail views read files through `Vault`; these helpers own the file
//! naming rules and duplicate checks.
use crate::error::{HubError, Result};
use crate::frontmatter::str_field;
use crate::paths::{slugify, unique_path};
use crate::study::Created;
use crate::templates::{self, render, Vars};
use crate::time;
use crate::vault::Vault;
use serde::Serialize;
use serde_json::Value;

fn create(v: &Vault, template: &str, rel: &str, vars: &Vars) -> Result<Created> {
    let raw = render(&templates::load(v.root(), template)?, vars);
    v.create_text(rel, &raw)?;
    let body_offset = raw.len() - crate::frontmatter::split(&raw).body.len();
    let dir = rel.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default();
    Ok(Created { path: rel.to_string(), dir, body_offset })
}

fn free_slug_path(v: &Vault, dir: &str, stem: &str) -> Result<String> {
    let abs = v.abs(dir)?;
    std::fs::create_dir_all(&abs)?;
    Ok(v.rel(&unique_path(&abs, stem, "md", "-")))
}

#[derive(Debug, Clone, Serialize)]
pub struct Duplicate {
    pub path: String,
    pub title: Option<String>,
}

/// SAP Note: file name is the note number; duplicates are blocked (spec 9.5).
pub fn create_sap_note(v: &Vault, note_no: &str, title: &str) -> Result<Created> {
    let no: String = note_no.trim().trim_start_matches('0').to_string();
    if no.is_empty() || !no.chars().all(|c| c.is_ascii_digit()) {
        return Err(HubError::Invalid("An SAP Note number is digits only, e.g. 1234567".into()));
    }
    if let Some(d) = find_sap_note(v, &no) {
        return Err(HubError::AlreadyExists(format!("SAP Note {no} is already in your collection: {}", d.path)));
    }
    let mut vars = Vars::new();
    vars.raw("note_no", &no).text("title", title.trim());
    create(v, "sap-note", &format!("04-sap-notes/{no}.md"), &vars)
}

pub fn find_sap_note(v: &Vault, no: &str) -> Option<Duplicate> {
    let rel = format!("04-sap-notes/{no}.md");
    if v.exists(&rel) {
        let title = v.read(&rel).ok().and_then(|d| str_field(&d.frontmatter, "title").map(|s| s.to_string()));
        return Some(Duplicate { path: rel, title });
    }
    None
}

fn normalise_url(u: &str) -> String {
    let u = u.trim().trim_end_matches('/');
    let u = u.split('#').next().unwrap_or(u);
    let u = u.strip_prefix("https://").or_else(|| u.strip_prefix("http://")).unwrap_or(u);
    u.strip_prefix("www.").unwrap_or(u).to_lowercase()
}

pub fn link_kind(url: &str) -> &'static str {
    let u = normalise_url(url);
    if u.starts_with("help.sap.com") {
        "help.sap.com"
    } else if u.starts_with("community.sap.com") || u.starts_with("blogs.sap.com") {
        "community-blog"
    } else if u.starts_with("youtube.com") || u.starts_with("youtu.be") || u.starts_with("vimeo.com") {
        "video"
    } else if u.starts_with("me.sap.com") || u.starts_with("launchpad.support.sap.com") {
        "sap-for-me"
    } else {
        "other"
    }
}

/// Existing link files with the same URL (spec 9.6 duplicate warning).
pub fn find_link(v: &Vault, url: &str) -> Vec<Duplicate> {
    let want = normalise_url(url);
    v.list_dir("05-links")
        .unwrap_or_default()
        .into_iter()
        .filter(|e| e.name.ends_with(".md"))
        .filter_map(|e| v.read(&e.path).ok())
        .filter(|d| str_field(&d.frontmatter, "url").map(normalise_url).as_deref() == Some(want.as_str()))
        .map(|d| Duplicate { title: str_field(&d.frontmatter, "title").map(|s| s.to_string()), path: d.path })
        .collect()
}

/// Quick add: creates `05-links/YYYY-MM-DD-<slug>.md`. Set `allow_duplicate` after warning the user.
pub fn create_link(v: &Vault, url: &str, title: &str, allow_duplicate: bool) -> Result<Created> {
    let url = url.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(HubError::Invalid("Paste a full link starting with http:// or https://".into()));
    }
    if !allow_duplicate {
        if let Some(d) = find_link(v, url).into_iter().next() {
            return Err(HubError::AlreadyExists(format!("You already saved this link: {}", d.path)));
        }
    }
    let title = if title.trim().is_empty() { normalise_url(url) } else { title.trim().to_string() };
    let stem = format!("{}-{}", time::today(time::now()), slugify(&title));
    let rel = free_slug_path(v, "05-links", &stem)?;
    let mut vars = Vars::new();
    vars.text("url", url).text("title", &title).raw("kind", link_kind(url));
    create(v, "link", &rel, &vars)
}

/// "Today" button: opens or creates `06-journal/YYYY/YYYY-MM-DD.md`.
pub fn journal_today(v: &Vault) -> Result<Created> {
    journal_day(v, &time::today(time::now()))
}

/// Create (or return) the journal entry for any day, `YYYY-MM-DD`.
pub fn journal_day(v: &Vault, date: &str) -> Result<Created> {
    let ok = date.len() == 10
        && date.char_indices().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() })
        && chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok();
    if !ok {
        return Err(HubError::Invalid("Pick a date like 2026-12-19".into()));
    }
    let today = date;
    let rel = format!("06-journal/{}/{today}.md", &today[..4]);
    if v.exists(&rel) {
        let raw = v.read(&rel)?.raw;
        let body_offset = raw.len() - crate::frontmatter::split(&raw).body.len();
        return Ok(Created { path: rel.clone(), dir: rel.rsplit_once('/').unwrap().0.into(), body_offset });
    }
    let mut vars = Vars::new();
    vars.raw("today", today);
    create(v, "journal", &rel, &vars)
}

pub fn create_task(v: &Vault, title: &str, section: &str) -> Result<Created> {
    let section = match section {
        "work" | "study" => section,
        _ => return Err(HubError::Invalid("Section must be work or study".into())),
    };
    let stem = format!("{}-{}", time::today(time::now()), slugify(title));
    let rel = free_slug_path(v, &format!("09-tasks/{section}"), &stem)?;
    let mut vars = Vars::new();
    vars.text("title", title.trim()).raw("section", section);
    create(v, "task", &rel, &vars)
}

pub fn create_question(v: &Vault, question: &str, topic: &str) -> Result<Created> {
    let topic_slug = slugify(if topic.trim().is_empty() { "general" } else { topic });
    let rel = free_slug_path(v, &format!("07-interview/questions/{topic_slug}"), &slugify(question))?;
    let mut vars = Vars::new();
    vars.text("title", question.trim()).text("topic", topic.trim());
    create(v, "question", &rel, &vars)
}

pub fn create_goal(v: &Vault, title: &str) -> Result<Created> {
    let rel = free_slug_path(v, "01-goals", &slugify(title))?;
    let mut vars = Vars::new();
    vars.text("title", title.trim());
    create(v, "goal", &rel, &vars)
}

pub fn create_exam(v: &Vault, code: &str, name: &str, passing_score: u32) -> Result<Created> {
    let dir = format!("02-exams/{}", slugify(code));
    if v.exists(&dir) {
        return Err(HubError::AlreadyExists(format!("Exam {code} already exists")));
    }
    let mut vars = Vars::new();
    vars.text("code", code.trim()).text("title", name.trim()).raw("passing_score", &passing_score.to_string());
    create(v, "exam", &format!("{dir}/exam.md"), &vars)
}

/// New syllabus area file in an exam's `syllabus/` folder (spec 9.4). The file
/// name starts with the order number so the folder lists in the same order.
pub fn create_syllabus_area(v: &Vault, exam_dir: &str, exam_code: &str, area: &str, weight_pct: &str, order: u32) -> Result<Created> {
    let exam_dir = exam_dir.trim_end_matches('/');
    if !exam_dir.starts_with("02-exams/") || exam_dir.contains("..") || !v.exists(exam_dir) {
        return Err(HubError::Invalid("Pick the exam this syllabus belongs to".into()));
    }
    if area.trim().is_empty() {
        return Err(HubError::Invalid("Give the area a name".into()));
    }
    let stem = format!("{order:02}-{}", slugify(area));
    let rel = free_slug_path(v, &format!("{exam_dir}/syllabus"), &stem)?;
    let mut vars = Vars::new();
    vars.text("exam", exam_code.trim())
        .text("title", area.trim())
        .text("weight_pct", weight_pct.trim())
        .raw("order", &order.to_string());
    create(v, "syllabus", &rel, &vars)
}

/// Book card in a classified folder (`category` like `procurement/inventory-management`).
pub fn create_book(v: &Vault, title: &str, category: &str) -> Result<Created> {
    let cat: Vec<String> = category.split('/').filter(|s| !s.trim().is_empty()).map(slugify).collect();
    let cat = cat.join("/");
    let dir = if cat.is_empty() { "08-books".to_string() } else { format!("08-books/{cat}") };
    let rel = free_slug_path(v, &dir, &slugify(title))?;
    let mut vars = Vars::new();
    vars.text("title", title.trim()).text("category", &cat);
    create(v, "book", &rel, &vars)
}

/// Create (or rename, via `Vault::rename`) a book category folder.
pub fn create_book_category(v: &Vault, category: &str) -> Result<String> {
    let cat: Vec<String> = category.split('/').filter(|s| !s.trim().is_empty()).map(slugify).collect();
    if cat.is_empty() {
        return Err(HubError::Invalid("Give the category a name".into()));
    }
    let rel = format!("08-books/{}", cat.join("/"));
    v.create_dir(&rel)?;
    Ok(rel)
}

/// Generic record type of a file, from its frontmatter.
pub fn record_type(fm: &Value) -> Option<&str> {
    str_field(fm, "type")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Vault) {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        crate::seed::ensure_structure(&v).unwrap();
        (d, v)
    }

    #[test]
    fn journal_entry_for_any_day() {
        let (_d, v) = setup();
        let c = journal_day(&v, "2026-11-03").unwrap();
        assert_eq!(c.path, "06-journal/2026/2026-11-03.md");
        assert_eq!(v.read(&c.path).unwrap().frontmatter["date"].as_str().map(|s| &s[..10]), Some("2026-11-03"));
        assert_eq!(journal_day(&v, "2026-11-03").unwrap().path, c.path);
        assert!(journal_day(&v, "2026-13-40").is_err());
        assert!(journal_day(&v, "../../x").is_err());
    }

    #[test]
    fn syllabus_areas_go_in_the_exam_folder() {
        let (_d, v) = setup();
        let e = create_exam(&v, "C_TS450", "S/4HANA Sourcing", 70).unwrap();
        let a = create_syllabus_area(&v, &e.dir, "C_TS450", "Inventory Management", "11-20", 3).unwrap();
        assert_eq!(a.path, "02-exams/c-ts450/syllabus/03-inventory-management.md");
        let d = v.read(&a.path).unwrap();
        assert_eq!(d.frontmatter["area"], "Inventory Management");
        assert_eq!(d.frontmatter["exam"], "C_TS450");
        assert_eq!(d.frontmatter["weight_pct"], "11-20");
        assert_eq!(d.frontmatter["order"], 3);
        let b = create_syllabus_area(&v, &e.dir, "C_TS450", "Inventory Management", "", 3).unwrap();
        assert_ne!(a.path, b.path);
        assert!(create_syllabus_area(&v, "02-exams/nope", "X", "A", "", 1).is_err());
        assert!(create_syllabus_area(&v, "../x", "X", "A", "", 1).is_err());
    }

    #[test]
    fn sap_notes_are_unique() {
        let (_d, v) = setup();
        let c = create_sap_note(&v, " 2902556 ", "MIRO: tolerance limits").unwrap();
        assert_eq!(c.path, "04-sap-notes/2902556.md");
        let d = v.read(&c.path).unwrap();
        assert_eq!(d.frontmatter["note_no"], 2902556);
        assert_eq!(d.frontmatter["title"], "MIRO: tolerance limits");
        let e = create_sap_note(&v, "2902556", "again").unwrap_err();
        assert_eq!(e.kind(), "already_exists");
        assert!(create_sap_note(&v, "12a", "x").is_err());
    }

    #[test]
    fn links_warn_on_duplicates() {
        let (_d, v) = setup();
        let url = "https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/obyc";
        let c = create_link(&v, url, "OBYC on help.sap.com", false).unwrap();
        assert!(c.path.starts_with("05-links/") && c.path.ends_with("-obyc-on-help-sap-com.md"));
        assert_eq!(v.read(&c.path).unwrap().frontmatter["kind"], "help.sap.com");
        assert_eq!(find_link(&v, "http://www.help.sap.com/docs/SAP_S4HANA_ON-PREMISE/obyc/").len(), 1);
        assert!(create_link(&v, url, "", false).is_err());
        assert!(create_link(&v, url, "", true).is_ok());
    }

    #[test]
    fn other_records() {
        let (_d, v) = setup();
        let j1 = journal_today(&v).unwrap();
        let j2 = journal_today(&v).unwrap();
        assert_eq!(j1.path, j2.path);
        let t = create_task(&v, "Write OBYC chapter", "study").unwrap();
        assert!(t.path.starts_with("09-tasks/study/"));
        assert!(create_task(&v, "x", "play").is_err());
        let q = create_question(&v, "How does the system find the G/L account for a GR?", "MM-config").unwrap();
        assert!(q.path.starts_with("07-interview/questions/mm-config/"));
        let b = create_book(&v, "Materials Management with S/4HANA", "Procurement/Inventory Management").unwrap();
        assert_eq!(b.path, "08-books/procurement/inventory-management/materials-management-with-s-4hana.md");
        assert!(create_goal(&v, "Lead S/4 procurement rollout").is_ok());
        assert!(create_exam(&v, "C_TS452", "dup", 76).is_err());
        for c in [j1, t, q, b] {
            let d = v.read(&c.path).unwrap();
            assert!(d.frontmatter["id"].is_string(), "{}", c.path);
        }
    }
}
