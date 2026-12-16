//! Record templates (spec section 12). The data repo's `_templates/` copies win,
//! so the user can edit them; the built-in copies are the fallback and the seed.
use crate::error::{HubError, Result};
use crate::frontmatter::yaml_inline;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;

pub const BUILT_IN: &[(&str, &str)] = &[
    ("goal", include_str!("../templates/goal.md")),
    ("exam", include_str!("../templates/exam.md")),
    ("syllabus", include_str!("../templates/syllabus.md")),
    ("sap-note", include_str!("../templates/sap-note.md")),
    ("link", include_str!("../templates/link.md")),
    ("journal", include_str!("../templates/journal.md")),
    ("question", include_str!("../templates/question.md")),
    ("quiz-schedule", include_str!("../templates/quiz-schedule.md")),
    ("book", include_str!("../templates/book.md")),
    ("task", include_str!("../templates/task.md")),
];

pub fn built_in(name: &str) -> Option<&'static str> {
    BUILT_IN.iter().find(|(n, _)| *n == name).map(|(_, t)| *t)
}

/// Placeholder values. `raw` values are inserted verbatim (ids, dates, numbers);
/// `text` values are YAML-quoted when needed, so titles like "GR/IR: basics" stay valid.
#[derive(Default, Debug, Clone)]
pub struct Vars {
    map: BTreeMap<String, String>,
}

impl Vars {
    pub fn new() -> Self {
        let now = crate::time::now();
        let mut v = Vars::default();
        v.raw("ulid", &ulid::Ulid::new().to_string());
        v.raw("now", &crate::time::iso(now));
        v.raw("today", &crate::time::today(now));
        v
    }
    pub fn raw(&mut self, k: &str, v: &str) -> &mut Self {
        self.map.insert(k.into(), v.into());
        self
    }
    pub fn text(&mut self, k: &str, v: &str) -> &mut Self {
        self.map.insert(k.into(), yaml_inline(&Value::String(v.into())));
        self
    }
    pub fn get(&self, k: &str) -> Option<&str> {
        self.map.get(k).map(|s| s.as_str())
    }
}

/// Load a template: `<data>/_templates/<name>.md` if present, else the built-in.
pub fn load(data_root: &Path, name: &str) -> Result<String> {
    let user = data_root.join("_templates").join(format!("{name}.md"));
    if let Ok(t) = std::fs::read_to_string(&user) {
        return Ok(t);
    }
    built_in(name)
        .map(|s| s.to_string())
        .ok_or_else(|| HubError::NotFound(format!("No template named {name}")))
}

/// Replace `{{name}}` placeholders. Unknown placeholders become `""` so the YAML stays valid.
pub fn render(template: &str, vars: &Vars) -> String {
    let mut out = String::with_capacity(template.len() + 64);
    let mut rest = template;
    while let Some(i) = rest.find("{{") {
        out.push_str(&rest[..i]);
        let after = &rest[i + 2..];
        match after.find("}}") {
            Some(j) => {
                let key = after[..j].trim();
                out.push_str(vars.get(key).unwrap_or("\"\""));
                rest = &after[j + 2..];
            }
            None => {
                out.push_str(&rest[i..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::{parse, split};

    #[test]
    fn every_template_renders_to_valid_yaml() {
        for (name, t) in BUILT_IN {
            let mut v = Vars::new();
            v.text("title", "GR/IR: clearing # tricky").raw("order", "3");
            let out = render(t, &v);
            assert!(!out.contains("{{"), "{name} left placeholders");
            let s = split(&out);
            let fm = parse(s.yaml.as_deref().expect(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(fm.get("type").is_some(), "{name} has no type");
            if fm.get("title").is_some() && *name != "sap-note" {
                assert_eq!(fm["title"], "GR/IR: clearing # tricky", "{name}");
            }
        }
    }
}
