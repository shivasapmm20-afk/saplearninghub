//! First-run folder structure (spec section 5). Idempotent: only creates what is missing,
//! so it is safe to run after every clone and on every start.
use crate::error::Result;
use crate::templates::{self, render, Vars};
use crate::vault::Vault;

pub const FOLDERS: &[&str] = &[
    "00-dashboard",
    "01-goals",
    "02-exams",
    "03-study",
    "04-sap-notes",
    "05-links",
    "06-journal",
    "07-interview/questions",
    "07-interview/sessions",
    "08-books",
    "09-tasks/work",
    "09-tasks/study",
    "_settings/wallpapers",
    "_templates",
    "_trash",
];

const SEED_FILES: &[(&str, &str)] = &[
    ("README.md", include_str!("../seed/README.md")),
    (".gitignore", include_str!("../seed/gitignore")),
    (".gitattributes", include_str!("../seed/gitattributes")),
    ("00-dashboard/dashboard.md", include_str!("../seed/dashboard.md")),
    ("_settings/profile.md", include_str!("../seed/profile.md")),
    ("_settings/appearance.md", include_str!("../seed/appearance.md")),
    ("_settings/launchpad.md", include_str!("../seed/launchpad.md")),
    ("_settings/sync.md", include_str!("../seed/sync.md")),
    ("_settings/lock.md", include_str!("../seed/lock.md")),
    ("_settings/layouts.md", include_str!("../seed/layouts.md")),
    ("07-interview/_schedule.md", include_str!("../templates/quiz-schedule.md")),
];

/// C_TS452 areas and weights (spec 9.4).
pub const C_TS452_AREAS: &[(&str, &str, &str)] = &[
    ("01-source-to-pay", "Source to Pay Process", "21-30"),
    ("02-special-procurement", "Special Procurement Process", "11-20"),
    ("03-master-data", "Master Data", "11-20"),
    ("04-source-determination", "Source Determination", "11-20"),
    ("05-configuration", "Configuration", "11-20"),
    ("06-contract-management", "Contract Management", "<=10"),
    ("07-inventory-management", "Inventory Management", "<=10"),
    ("08-mrp", "Materials Requirement Planning", "<=10"),
];

/// Create missing folders and files. Returns the relative paths created.
pub fn ensure_structure(v: &Vault) -> Result<Vec<String>> {
    let mut created = Vec::new();
    for f in FOLDERS {
        let p = v.abs(f)?;
        if !p.exists() {
            std::fs::create_dir_all(&p)?;
        }
        // Git ignores empty folders; a .gitkeep keeps the layout visible on GitHub.
        let keep = p.join(".gitkeep");
        let empty = std::fs::read_dir(&p).map(|mut r| r.next().is_none()).unwrap_or(false);
        if empty {
            std::fs::write(&keep, "")?;
            created.push(format!("{f}/.gitkeep"));
        }
    }
    for (rel, content) in SEED_FILES {
        if !v.exists(rel) {
            v.write_text(rel, content, None)?;
            created.push(rel.to_string());
        }
    }
    for (name, content) in templates::BUILT_IN {
        let rel = format!("_templates/{name}.md");
        if !v.exists(&rel) {
            v.write_text(&rel, content, None)?;
            created.push(rel);
        }
    }
    created.extend(seed_exam(v)?);
    Ok(created)
}

fn seed_exam(v: &Vault) -> Result<Vec<String>> {
    let mut created = Vec::new();
    if v.exists("02-exams/c-ts452") {
        return Ok(created);
    }
    let mut vars = Vars::new();
    vars.raw("code", "C_TS452")
        .text("title", "SAP Certified Associate - SAP S/4HANA Sourcing and Procurement")
        .raw("passing_score", "76");
    let exam = render(&templates::load(v.root(), "exam")?, &vars);
    v.write_text("02-exams/c-ts452/exam.md", &exam, None)?;
    created.push("02-exams/c-ts452/exam.md".into());
    for (i, (slug, area, weight)) in C_TS452_AREAS.iter().enumerate() {
        let mut vars = Vars::new();
        vars.raw("exam", "C_TS452")
            .text("title", area)
            .text("weight_pct", weight)
            .raw("order", &(i + 1).to_string());
        let rel = format!("02-exams/c-ts452/syllabus/{slug}.md");
        v.write_text(&rel, &render(&templates::load(v.root(), "syllabus")?, &vars), None)?;
        created.push(rel);
    }
    Ok(created)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeds_once() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        let first = ensure_structure(&v).unwrap();
        assert!(first.contains(&"_settings/profile.md".to_string()));
        assert!(v.exists("09-tasks/study/.gitkeep"));
        assert!(v.exists("_templates/sap-note.md"));
        assert!(v.exists("03-study/.gitkeep"));
        let area = v.read("02-exams/c-ts452/syllabus/06-contract-management.md").unwrap();
        assert_eq!(area.frontmatter["weight_pct"], "<=10");
        assert_eq!(area.frontmatter["area"], "Contract Management");
        let profile = v.read("_settings/profile.md").unwrap();
        assert_eq!(profile.frontmatter["display_name"], "Shiva Arul");
        // User edits survive a second run.
        v.write_text("README.md", "mine", None).unwrap();
        let second = ensure_structure(&v).unwrap();
        assert!(second.is_empty(), "second run created {second:?}");
        assert_eq!(v.read("README.md").unwrap().raw, "mine");
    }
}
