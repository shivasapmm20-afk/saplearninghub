//! YAML frontmatter that round-trips byte for byte.
//!
//! The raw YAML text is kept as-is. Field updates patch only the lines of the
//! keys being changed, so unknown fields, comments, ordering and formatting
//! written by the user (or Obsidian, or GitHub.com) survive every save.
use crate::error::{HubError, Result};
use serde_json::{Map, Value};

#[derive(Debug, Clone, PartialEq)]
pub struct Split {
    /// YAML between the `---` fences, without the fences. `None` if the file has none.
    pub yaml: Option<String>,
    /// Everything after the closing fence.
    pub body: String,
}

/// Split a Markdown file into frontmatter and body. Accepts a BOM and CRLF.
pub fn split(raw: &str) -> Split {
    let text = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let first_end = text.find('\n');
    let first = first_end.map(|i| &text[..i]).unwrap_or(text);
    if first.trim_end_matches('\r') != "---" {
        return Split { yaml: None, body: raw.to_string() };
    }
    let mut pos = first_end.unwrap() + 1;
    let start = pos;
    while pos <= text.len() {
        let end = text[pos..].find('\n').map(|i| pos + i);
        let line = &text[pos..end.unwrap_or(text.len())];
        let l = line.trim_end_matches('\r');
        if l == "---" || l == "..." {
            let yaml = text[start..pos].to_string();
            let body = match end {
                Some(e) => text[e + 1..].to_string(),
                None => String::new(),
            };
            return Split { yaml: Some(yaml), body };
        }
        match end {
            Some(e) => pos = e + 1,
            None => break,
        }
    }
    // Unterminated fence: treat the whole thing as body, never guess.
    Split { yaml: None, body: raw.to_string() }
}

/// Join frontmatter and body back into a file.
pub fn join(yaml: Option<&str>, body: &str) -> String {
    match yaml {
        None => body.to_string(),
        Some(y) => {
            let mut s = String::with_capacity(y.len() + body.len() + 8);
            s.push_str("---\n");
            s.push_str(y);
            if !y.is_empty() && !y.ends_with('\n') {
                s.push('\n');
            }
            s.push_str("---\n");
            s.push_str(body);
            s
        }
    }
}

/// Parse frontmatter YAML into JSON for the front end. Empty -> `{}`.
pub fn parse(yaml: &str) -> Result<Value> {
    if yaml.trim().is_empty() {
        return Ok(Value::Object(Map::new()));
    }
    let v: serde_yaml::Value = serde_yaml::from_str(yaml)?;
    Ok(yaml_to_json(v))
}

/// Lenient parse used for listings and search: broken YAML yields `{}`.
pub fn parse_lenient(yaml: Option<&str>) -> Value {
    yaml.and_then(|y| parse(y).ok()).unwrap_or_else(|| Value::Object(Map::new()))
}

fn yaml_to_json(v: serde_yaml::Value) -> Value {
    use serde_yaml::Value as Y;
    match v {
        Y::Null => Value::Null,
        Y::Bool(b) => Value::Bool(b),
        Y::Number(n) => {
            if let Some(i) = n.as_i64() {
                Value::from(i)
            } else if let Some(u) = n.as_u64() {
                Value::from(u)
            } else {
                n.as_f64().map(Value::from).unwrap_or(Value::Null)
            }
        }
        Y::String(s) => Value::String(s),
        Y::Sequence(seq) => Value::Array(seq.into_iter().map(yaml_to_json).collect()),
        Y::Mapping(m) => {
            let mut out = Map::new();
            for (k, v) in m {
                let key = match k {
                    Y::String(s) => s,
                    other => serde_yaml::to_string(&other).unwrap_or_default().trim().to_string(),
                };
                out.insert(key, yaml_to_json(v));
            }
            Value::Object(out)
        }
        Y::Tagged(t) => yaml_to_json(t.value),
    }
}

/// Render a JSON value as a single-line YAML value (plain when safe, quoted otherwise).
pub fn yaml_inline(v: &Value) -> String {
    render(v, false)
}

fn render(v: &Value, in_flow: bool) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => {
            if is_plain_safe(s, in_flow) {
                s.clone()
            } else {
                serde_json::to_string(s).unwrap()
            }
        }
        Value::Array(a) => {
            let items: Vec<String> = a.iter().map(|x| render(x, true)).collect();
            format!("[{}]", items.join(", "))
        }
        Value::Object(o) => {
            let items: Vec<String> = o
                .iter()
                .map(|(k, x)| format!("{}: {}", render(&Value::String(k.clone()), true), render(x, true)))
                .collect();
            format!("{{{}}}", items.join(", "))
        }
    }
}

fn is_plain_safe(s: &str, in_flow: bool) -> bool {
    if s.is_empty() || s.trim() != s || s.contains('\n') || s.contains('\r') || s.contains('\t') {
        return false;
    }
    let first = s.chars().next().unwrap();
    if "-?:,[]{}#&*!|>'\"%@`".contains(first) {
        return false;
    }
    if s.contains(": ") || s.contains(" #") || s.ends_with(':') {
        return false;
    }
    if in_flow && s.contains([',', '[', ']', '{', '}']) {
        return false;
    }
    let lower = s.to_ascii_lowercase();
    if ["true", "false", "null", "yes", "no", "on", "off", "~", "y", "n"].contains(&lower.as_str()) {
        return false;
    }
    // Anything YAML would read as a number or date must be quoted to stay a string.
    if s.parse::<f64>().is_ok() || looks_numeric(s) {
        return false;
    }
    true
}

fn looks_numeric(s: &str) -> bool {
    s.starts_with("0x") || s.starts_with("0o") || s.starts_with('.') || s.chars().all(|c| c.is_ascii_digit() || c == '_' || c == '.' || c == '-' || c == '+' || c == 'e' || c == 'E') && s.chars().any(|c| c.is_ascii_digit())
}

/// Set (or add) top-level keys in raw YAML, touching only those keys' lines.
/// A trailing `# comment` on a replaced line is kept.
pub fn set_fields(yaml: &str, fields: &[(&str, Value)]) -> String {
    let mut lines: Vec<String> = yaml.lines().map(|l| l.to_string()).collect();
    for (key, value) in fields {
        let rendered = yaml_inline(value);
        match find_key(&lines, key) {
            Some((start, end)) => {
                let comment = trailing_comment(&lines[start], key);
                let mut line = format!("{key}: {rendered}");
                if let Some(c) = comment {
                    let pad = 25usize.saturating_sub(line.len()).max(1);
                    line.push_str(&" ".repeat(pad));
                    line.push_str(&c);
                }
                lines.splice(start..end, std::iter::once(line));
            }
            None => lines.push(format!("{key}: {rendered}")),
        }
    }
    let mut out = lines.join("\n");
    out.push('\n');
    out
}

/// Remove a top-level key and its continuation lines.
pub fn remove_field(yaml: &str, key: &str) -> String {
    let mut lines: Vec<String> = yaml.lines().map(|l| l.to_string()).collect();
    if let Some((s, e)) = find_key(&lines, key) {
        lines.drain(s..e);
    }
    let mut out = lines.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

/// Line range [start, end) holding a top-level key and its nested lines.
fn find_key(lines: &[String], key: &str) -> Option<(usize, usize)> {
    let start = lines.iter().position(|l| key_of(l).map(|k| k == key).unwrap_or(false))?;
    let mut end = start + 1;
    while end < lines.len() {
        let l = &lines[end];
        let continuation = l.starts_with(' ') || l.starts_with('\t') || l.starts_with("- ") || l == "-";
        if continuation {
            end += 1;
            continue;
        }
        if l.trim().is_empty() {
            // Blank lines belong to the value only if indented content follows.
            let next = lines[end..].iter().find(|x| !x.trim().is_empty());
            if next.map(|x| x.starts_with(' ') || x.starts_with('\t')).unwrap_or(false) {
                end += 1;
                continue;
            }
        }
        break;
    }
    Some((start, end))
}

fn key_of(line: &str) -> Option<&str> {
    if line.starts_with([' ', '\t', '#', '-']) {
        return None;
    }
    let idx = line.find(':')?;
    let rest = &line[idx + 1..];
    if !(rest.is_empty() || rest.starts_with(' ') || rest.starts_with('\t')) {
        return None;
    }
    Some(line[..idx].trim().trim_matches(|c| c == '"' || c == '\''))
}

fn trailing_comment(line: &str, key: &str) -> Option<String> {
    let rest = &line[line.find(':')? + 1..];
    let _ = key;
    let mut in_s = false;
    let mut in_d = false;
    let bytes: Vec<char> = rest.chars().collect();
    for (i, c) in bytes.iter().enumerate() {
        match c {
            '\'' if !in_d => in_s = !in_s,
            '"' if !in_s => in_d = !in_d,
            '#' if !in_s && !in_d && i > 0 && bytes[i - 1].is_whitespace() => {
                return Some(bytes[i..].iter().collect());
            }
            _ => {}
        }
    }
    None
}

/// Convenience: read a string field.
pub fn str_field<'a>(fm: &'a Value, key: &str) -> Option<&'a str> {
    fm.get(key).and_then(|v| v.as_str())
}

pub fn require_object(v: &Value) -> Result<&Map<String, Value>> {
    v.as_object().ok_or_else(|| HubError::Invalid("Frontmatter must be a YAML mapping".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CHAPTER: &str = "---\ntype: chapter\nid: 01J\ntitle: Account Determination\nstatus: not-started      # not-started | reading | done | revise\nsyllabus: []             # e.g. [\"[[05-configuration]]\"]\nmy_custom: {a: 1}\nnested:\n  - one\n  - two\nupdated: 2026-12-13T10:00:00+05:30\n---\n## Summary in my words\n\nBSX and WRX.\n";

    #[test]
    fn split_and_join_round_trip_exactly() {
        let s = split(CHAPTER);
        assert!(s.yaml.as_ref().unwrap().starts_with("type: chapter"));
        assert!(s.body.starts_with("## Summary"));
        assert_eq!(join(s.yaml.as_deref(), &s.body), CHAPTER);
    }

    #[test]
    fn no_frontmatter() {
        let s = split("# Title\n---\nnot fm\n");
        assert!(s.yaml.is_none());
        let s = split("---\nunterminated: true\n");
        assert!(s.yaml.is_none());
    }

    #[test]
    fn crlf_and_bom() {
        let s = split("\u{feff}---\r\ntype: doc\r\n---\r\nbody\r\n");
        assert_eq!(s.yaml.as_deref(), Some("type: doc\r\n"));
        assert_eq!(s.body, "body\r\n");
    }

    #[test]
    fn parse_to_json() {
        let s = split(CHAPTER);
        let v = parse(s.yaml.as_deref().unwrap()).unwrap();
        assert_eq!(v["title"], "Account Determination");
        assert_eq!(v["my_custom"]["a"], 1);
        assert_eq!(v["nested"][1], "two");
        assert_eq!(v["updated"], "2026-12-13T10:00:00+05:30");
    }

    #[test]
    fn set_fields_touches_only_target_lines() {
        let y = split(CHAPTER).yaml.unwrap();
        let out = set_fields(&y, &[("status", json!("reading")), ("nested", json!(["x"])), ("new_one", json!(3))]);
        assert!(out.contains("status: reading"));
        assert!(out.contains("# not-started | reading | done | revise"));
        assert!(out.contains("my_custom: {a: 1}"));
        assert!(out.contains("syllabus: []             # e.g."));
        assert!(!out.contains("  - one"));
        let v = parse(&out).unwrap();
        assert_eq!(v["status"], "reading");
        assert_eq!(v["nested"], json!(["x"]));
        assert_eq!(v["new_one"], 3);
        assert_eq!(v["my_custom"]["a"], 1);
        assert_eq!(v["title"], "Account Determination");
    }

    #[test]
    fn inline_values_round_trip_through_yaml() {
        let cases = vec![
            json!("plain text"),
            json!("needs: quoting"),
            json!("123"),
            json!("2026-12-13"),
            json!("yes"),
            json!("#hash"),
            json!("[[account-determination]]"),
            json!(["[[05-configuration]]", "a, b", "MIRO"]),
            json!({"date": "2027-03-01", "score": 72}),
            json!(null),
            json!(true),
            json!(2.5),
            json!("Lead S/4 rollout: phase 1"),
        ];
        for c in cases {
            let y = format!("k: {}\n", yaml_inline(&c));
            let back = parse(&y).unwrap();
            assert_eq!(back["k"], c, "round trip failed for {y}");
        }
    }

    #[test]
    fn remove_key() {
        let y = "a: 1\nb:\n  - x\nc: 3\n";
        assert_eq!(remove_field(y, "b"), "a: 1\nc: 3\n");
    }
}
