//! Full-text search over everything in the data folder (spec 10): titles,
//! bodies (Markdown and Word text) and frontmatter values. Plain rules, no AI.
//!
//! In-memory inverted index, built on all CPU cores at unlock and updated
//! incrementally from file-change and pull events. It is a cache: nothing here
//! is ever written into the data repo.
use crate::frontmatter::str_field;
use crate::vault::{IndexDoc, Vault};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};

const W_TITLE: f32 = 3.0;
const W_KEY: f32 = 3.0; // note_no, tcodes
const W_TAGS: f32 = 2.0;
const W_META: f32 = 1.0;
const W_BODY: f32 = 1.0;
const SNIPPET_CHARS: usize = 160;
const MAX_MATCHES: usize = 8;
use crate::docx::{HEADING_MARK, PAGE_MARK};

#[derive(Debug, Clone, Serialize)]
pub struct Hit {
    pub path: String,
    pub kind: String,
    pub title: String,
    /// Folder breadcrumb, e.g. ["03-study", "Procurement", "Account Determination"].
    pub breadcrumb: Vec<String>,
    pub snippet: String,
    /// Character ranges [start, end) inside `snippet` to highlight.
    pub highlights: Vec<(usize, usize)>,
    /// Section heading the first match sits under (Word heading or Markdown `#`).
    pub section: Option<String>,
    /// Approximate page of the first match (Word files that record page breaks).
    pub page: Option<u32>,
    /// Every place inside the text where the words occur (up to MAX_MATCHES).
    pub matches: Vec<Match>,
    pub score: f32,
}

/// One place inside a document where the searched words occur.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Match {
    pub section: Option<String>,
    pub page: Option<u32>,
    pub snippet: String,
    pub highlights: Vec<(usize, usize)>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Filters {
    #[serde(default)]
    pub kinds: Vec<String>,
    /// Kinds to leave out (e.g. modules the user removed from the app).
    #[serde(default)]
    pub exclude_kinds: Vec<String>,
    pub topic: Option<String>,
    /// Study drill-down: chapter name within the topic.
    pub chapter: Option<String>,
    pub tag: Option<String>,
    pub component: Option<String>,
    pub tcode: Option<String>,
    /// Inclusive `YYYY-MM-DD` bounds on the record date (date / found_on / updated / modified).
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Debug, Clone)]
struct Doc {
    path: String,
    kind: String,
    title: String,
    topic: String,
    tags: Vec<String>,
    component: String,
    note_no: String,
    tcodes: Vec<String>,
    /// Study chapters: (topic folder, chapter folder) for the Topic > Chapter facet.
    study: Option<(String, String)>,
    date: String,
    body: String,
}

/// Counts per facet value over the current result set, for drill-down menus.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Facets {
    pub kind: BTreeMap<String, usize>,
    pub topic: BTreeMap<String, usize>,
    /// "Topic > Chapter" counts for study material.
    pub chapter: BTreeMap<String, usize>,
    pub tag: BTreeMap<String, usize>,
    pub component: BTreeMap<String, usize>,
    pub tcode: BTreeMap<String, usize>,
    /// "YYYY-MM" buckets.
    pub month: BTreeMap<String, usize>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct SearchResult {
    pub total: usize,
    pub hits: Vec<Hit>,
    pub facets: Facets,
    pub took_ms: u64,
}

#[derive(Default)]
pub struct SearchIndex {
    docs: Vec<Option<Doc>>,
    by_path: HashMap<String, usize>,
    /// term -> doc -> weighted term frequency
    postings: BTreeMap<String, HashMap<usize, f32>>,
    /// doc -> its terms (for removal)
    doc_terms: HashMap<usize, Vec<String>>,
    live: usize,
}

pub fn tokenize(s: &str) -> impl Iterator<Item = String> + '_ {
    s.split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|t| !t.is_empty())
        .map(|t| t.to_lowercase())
}

fn value_strings(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => out.push(s.clone()),
        Value::Number(n) => out.push(n.to_string()),
        Value::Array(a) => a.iter().for_each(|x| value_strings(x, out)),
        Value::Object(o) => o.values().for_each(|x| value_strings(x, out)),
        _ => {}
    }
}

fn strings(v: Option<&Value>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(v) = v {
        value_strings(v, &mut out);
    }
    out
}

fn kind_for(d: &IndexDoc) -> String {
    if let Some(t) = str_field(&d.frontmatter, "type") {
        return match t {
            "sap-note" => "note".into(),
            other => other.into(),
        };
    }
    if d.path.starts_with("03-study/") { "chapter".into() } else { "doc".into() }
}

/// Turn a file into a search document plus its weighted term counts.
fn analyse(d: &IndexDoc) -> (Doc, HashMap<String, f32>) {
    let fm = &d.frontmatter;
    let title = str_field(fm, "title")
        .or_else(|| str_field(fm, "question"))
        .or_else(|| str_field(fm, "area"))
        .or_else(|| str_field(fm, "name"))
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| d.path.rsplit('/').next().unwrap_or("").rsplit_once('.').map(|(s, _)| s.to_string()).unwrap_or_default());
    let note_no = fm.get("note_no").map(|v| strings(Some(v)).join(" ")).unwrap_or_default();
    let tags = strings(fm.get("tags"));
    let date = ["date", "found_on", "updated", "created"]
        .iter()
        .find_map(|k| str_field(fm, k))
        .map(|s| s.chars().take(10).collect())
        .or_else(|| d.modified.as_ref().map(|m| m.chars().take(10).collect()))
        .unwrap_or_default();
    let mut terms: HashMap<String, f32> = HashMap::new();
    let mut add = |text: &str, w: f32| {
        for t in tokenize(text) {
            *terms.entry(t).or_default() += w;
        }
    };
    add(&title, W_TITLE);
    add(&note_no, W_KEY);
    for t in strings(fm.get("tcodes")) {
        add(&t, W_KEY);
    }
    for t in &tags {
        add(t, W_TAGS);
    }
    if let Some(o) = fm.as_object() {
        for (k, v) in o {
            if ["title", "note_no", "tcodes", "tags", "id", "created", "updated", "type"].contains(&k.as_str()) {
                continue;
            }
            for s in strings(Some(v)) {
                add(&s, W_META);
            }
        }
    }
    add(&d.body, W_BODY);
    // The path carries topic / chapter names for Word chapters and folders.
    add(&d.path.replace('/', " "), 0.5);
    let doc = Doc {
        path: d.path.clone(),
        kind: kind_for(d),
        title,
        topic: str_field(fm, "topic").filter(|t| !t.is_empty()).map(String::from).unwrap_or_else(|| {
            let parts: Vec<&str> = d.path.split('/').collect();
            if parts.len() >= 3 && parts[0] == "03-study" { parts[1].to_string() } else { String::new() }
        }),
        tags,
        component: str_field(fm, "component").unwrap_or("").to_string(),
        note_no,
        tcodes: strings(fm.get("tcodes")).into_iter().map(|t| t.to_uppercase()).collect(),
        study: {
            let parts: Vec<&str> = d.path.split('/').collect();
            (parts.len() >= 4 && parts[0] == "03-study").then(|| (parts[1].to_string(), parts[2].to_string()))
        },
        date,
        body: d.body.clone(),
    };
    (doc, terms)
}

fn edit_distance_le1(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let (la, lb) = (a.len(), b.len());
    if la.abs_diff(lb) > 1 {
        return false;
    }
    let (mut i, mut j, mut edits) = (0, 0, 0);
    while i < la && j < lb {
        if a[i] == b[j] {
            i += 1;
            j += 1;
            continue;
        }
        edits += 1;
        if edits > 1 {
            return false;
        }
        match la.cmp(&lb) {
            std::cmp::Ordering::Greater => i += 1,
            std::cmp::Ordering::Less => j += 1,
            std::cmp::Ordering::Equal => {
                i += 1;
                j += 1;
            }
        }
    }
    edits + (la - i) + (lb - j) <= 1
}

impl SearchIndex {
    /// Build from the whole data folder using every core.
    pub fn build(vault: &Vault) -> SearchIndex {
        let docs = vault.index_documents();
        Self::from_docs(&docs)
    }

    pub fn from_docs(docs: &[IndexDoc]) -> SearchIndex {
        let analysed: Vec<(Doc, HashMap<String, f32>)> = docs.par_iter().map(analyse).collect();
        let mut idx = SearchIndex::default();
        for (doc, terms) in analysed {
            idx.insert(doc, terms);
        }
        idx
    }

    pub fn len(&self) -> usize {
        self.live
    }
    pub fn is_empty(&self) -> bool {
        self.live == 0
    }

    fn insert(&mut self, doc: Doc, terms: HashMap<String, f32>) {
        let id = self.docs.len();
        self.by_path.insert(doc.path.clone(), id);
        self.docs.push(Some(doc));
        let mut list = Vec::with_capacity(terms.len());
        for (t, w) in terms {
            self.postings.entry(t.clone()).or_default().insert(id, w);
            list.push(t);
        }
        self.doc_terms.insert(id, list);
        self.live += 1;
    }

    pub fn remove(&mut self, path: &str) {
        let Some(id) = self.by_path.remove(path) else { return };
        for t in self.doc_terms.remove(&id).unwrap_or_default() {
            if let Some(p) = self.postings.get_mut(&t) {
                p.remove(&id);
                if p.is_empty() {
                    self.postings.remove(&t);
                }
            }
        }
        self.docs[id] = None;
        self.live -= 1;
    }

    /// Re-read the given paths (changed, added or deleted) from disk.
    pub fn update_paths(&mut self, vault: &Vault, paths: &[String]) {
        let fresh: Vec<(String, Option<(Doc, HashMap<String, f32>)>)> = paths
            .par_iter()
            .map(|p| {
                let wanted = p.ends_with(".md") || p.to_lowercase().ends_with(".docx");
                let skip = p.starts_with("_trash/") || p.starts_with("_templates/");
                let doc = if wanted && !skip { vault.index_doc(p).map(|d| analyse(&d)) } else { None };
                (p.clone(), doc)
            })
            .collect();
        for (p, d) in fresh {
            self.remove(&p);
            if let Some((doc, terms)) = d {
                self.insert(doc, terms);
            }
        }
    }

    /// Candidate index terms for one query token: exact, prefix, then fuzzy.
    fn expand(&self, token: &str) -> Vec<(&str, f32)> {
        let mut out: Vec<(&str, f32)> = Vec::new();
        if let Some((t, _)) = self.postings.get_key_value(token) {
            out.push((t.as_str(), 1.0));
        }
        if token.chars().count() >= 2 {
            for (t, _) in self.postings.range(token.to_string()..).take_while(|(t, _)| t.starts_with(token)) {
                if t != token {
                    out.push((t.as_str(), 0.6));
                }
            }
        }
        if out.is_empty() && token.chars().count() >= 4 {
            let terms: Vec<&String> = self.postings.keys().collect();
            let fuzzy: Vec<&str> = terms.par_iter().filter(|t| edit_distance_le1(token, t)).map(|t| t.as_str()).collect();
            out.extend(fuzzy.into_iter().map(|t| (t, 0.4)));
        }
        out
    }

    /// Simple form: top `limit` hits.
    pub fn search(&self, query: &str, filters: &Filters, limit: usize) -> Vec<Hit> {
        let tokens: Vec<String> = tokenize(query).collect();
        if tokens.is_empty() {
            return vec![];
        }
        self.query(query, filters, 0, limit).hits
    }

    /// Full knowledge-base query: paged hits, total and facet counts.
    /// An empty `query` browses everything that passes the filters (newest first),
    /// so the UI can drill down by module / topic > chapter / tag without typing.
    pub fn query(&self, query: &str, filters: &Filters, offset: usize, limit: usize) -> SearchResult {
        let t0 = std::time::Instant::now();
        let tokens: Vec<String> = tokenize(query).collect();
        let ranked = if tokens.is_empty() { self.browse(filters) } else { self.rank(query, &tokens, filters) };
        let mut facets = Facets::default();
        for (id, _) in &ranked {
            let d = self.docs[*id].as_ref().unwrap();
            let bump = |m: &mut BTreeMap<String, usize>, k: &str| {
                if !k.is_empty() {
                    *m.entry(k.to_string()).or_default() += 1;
                }
            };
            bump(&mut facets.kind, &d.kind);
            bump(&mut facets.topic, &d.topic);
            if let Some((t, c)) = &d.study {
                bump(&mut facets.chapter, &format!("{t} > {c}"));
            }
            for t in &d.tags {
                bump(&mut facets.tag, t);
            }
            bump(&mut facets.component, &d.component);
            for t in &d.tcodes {
                bump(&mut facets.tcode, t);
            }
            if d.date.len() >= 7 {
                bump(&mut facets.month, &d.date[..7]);
            }
        }
        let total = ranked.len();
        let hits = ranked
            .into_iter()
            .skip(offset)
            .take(limit)
            .map(|(id, score)| {
                let d = self.docs[id].as_ref().unwrap();
                let matches = find_matches(&d.body, &tokens, MAX_MATCHES);
                let first = matches.first().cloned().unwrap_or_else(|| lead(&d.body));
                let mut crumbs: Vec<String> = d.path.split('/').map(String::from).collect();
                crumbs.pop();
                Hit {
                    path: d.path.clone(),
                    kind: d.kind.clone(),
                    title: d.title.clone(),
                    breadcrumb: crumbs,
                    snippet: first.snippet,
                    highlights: first.highlights,
                    section: first.section,
                    page: first.page,
                    matches,
                    score,
                }
            })
            .collect();
        SearchResult { total, hits, facets, took_ms: t0.elapsed().as_millis() as u64 }
    }

    fn browse(&self, filters: &Filters) -> Vec<(usize, f32)> {
        let mut v: Vec<(usize, &Doc)> = self
            .docs
            .iter()
            .enumerate()
            .filter_map(|(i, d)| d.as_ref().filter(|d| self.passes(d, filters)).map(|d| (i, d)))
            .collect();
        v.sort_by(|a, b| b.1.date.cmp(&a.1.date).then(a.1.title.to_lowercase().cmp(&b.1.title.to_lowercase())));
        v.into_iter().map(|(i, _)| (i, 0.0)).collect()
    }

    fn rank(&self, query: &str, tokens: &[String], filters: &Filters) -> Vec<(usize, f32)> {
        let n = self.live.max(1) as f32;
        // AND across tokens: a doc must match every token (via any expansion).
        let mut scores: Option<HashMap<usize, f32>> = None;
        for tok in tokens {
            let mut s: HashMap<usize, f32> = HashMap::new();
            for (term, factor) in self.expand(tok) {
                let post = &self.postings[term];
                let idf = (1.0 + n / post.len() as f32).ln();
                for (doc, w) in post {
                    let v = factor * (1.0 + w.ln_1p()) * idf * w.sqrt();
                    let e = s.entry(*doc).or_default();
                    *e = e.max(v);
                }
            }
            scores = Some(match scores {
                None => s,
                Some(prev) => prev.into_iter().filter_map(|(d, v)| s.get(&d).map(|x| (d, v + x))).collect(),
            });
        }
        let q_trim = query.trim().trim_start_matches('0');
        let mut hits: Vec<(usize, f32)> = scores
            .unwrap_or_default()
            .into_iter()
            .filter_map(|(id, mut sc)| {
                let d = self.docs[id].as_ref()?;
                if !self.passes(d, filters) {
                    return None;
                }
                // An SAP Note number typed exactly always ranks first.
                if !q_trim.is_empty() && q_trim.chars().all(|c| c.is_ascii_digit()) && d.note_no == q_trim {
                    sc += 10_000.0;
                }
                if d.title.eq_ignore_ascii_case(query.trim()) {
                    sc += 50.0;
                }
                Some((id, sc))
            })
            .collect();
        hits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal).then(a.0.cmp(&b.0)));
        hits
    }

    fn passes(&self, d: &Doc, f: &Filters) -> bool {
        if !f.kinds.is_empty() && !f.kinds.iter().any(|k| k == &d.kind) {
            return false;
        }
        if f.exclude_kinds.iter().any(|k| k == &d.kind) {
            return false;
        }
        if let Some(t) = &f.topic {
            let in_path = d.path.split('/').any(|p| p.eq_ignore_ascii_case(t));
            if !d.topic.eq_ignore_ascii_case(t) && !in_path {
                return false;
            }
        }
        if let Some(c) = &f.chapter {
            if !d.study.as_ref().map(|(_, ch)| ch.eq_ignore_ascii_case(c)).unwrap_or(false) {
                return false;
            }
        }
        if let Some(t) = &f.tcode {
            if !d.tcodes.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                return false;
            }
        }
        if let Some(t) = &f.tag {
            if !d.tags.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                return false;
            }
        }
        if let Some(c) = &f.component {
            if !d.component.to_lowercase().starts_with(&c.to_lowercase()) {
                return false;
            }
        }
        if let Some(from) = &f.from {
            if d.date.is_empty() || d.date.as_str() < from.as_str() {
                return false;
            }
        }
        if let Some(to) = &f.to {
            if d.date.is_empty() || d.date.as_str() > to.as_str() {
                return false;
            }
        }
        true
    }
}

fn clean(c: char) -> char {
    if c == '\n' || c == HEADING_MARK || c == PAGE_MARK || c == '\t' { ' ' } else { c }
}

/// The opening text of a document, used when the words only matched its title or path.
fn lead(body: &str) -> Match {
    let chars: Vec<char> = body.chars().collect();
    let end = SNIPPET_CHARS.min(chars.len());
    let text: String = chars[..end].iter().map(|&c| clean(c)).collect();
    let suffix = if end < chars.len() { "…" } else { "" };
    Match { section: None, page: None, snippet: format!("{}{suffix}", text.trim()), highlights: vec![] }
}

/// Heading of the section that contains char position `pos`: the nearest heading
/// line above it (Word heading paragraph, or a Markdown `#` line).
fn section_at(chars: &[char], pos: usize) -> Option<String> {
    let mut end = pos;
    loop {
        let start = chars[..end].iter().rposition(|&c| c == '\n').map(|i| i + 1).unwrap_or(0);
        let line: String = chars[start..chars[start..].iter().position(|&c| c == '\n').map(|i| start + i).unwrap_or(chars.len())].iter().collect();
        let l = line.trim_start_matches(PAGE_MARK);
        if let Some(h) = l.strip_prefix(HEADING_MARK) {
            let h = h.replace(PAGE_MARK, "").trim().to_string();
            if !h.is_empty() {
                return Some(h);
            }
        } else if l.starts_with('#') {
            let h = l.trim_start_matches('#').trim().to_string();
            if !h.is_empty() {
                return Some(h);
            }
        }
        if start == 0 {
            return None;
        }
        end = start - 1;
    }
}

/// Every place the tokens occur (one entry per ~snippet window), each with its
/// section heading, approximate page and a highlighted snippet.
fn find_matches(body: &str, tokens: &[String], max: usize) -> Vec<Match> {
    let chars: Vec<char> = body.chars().collect();
    let lower: Vec<char> = body.to_lowercase().chars().collect();
    // to_lowercase can change length for a few scripts; skip in-text matches then.
    if lower.len() != chars.len() || tokens.is_empty() {
        return vec![];
    }
    let toks: Vec<Vec<char>> = tokens.iter().map(|t| t.chars().collect()).filter(|t: &Vec<char>| !t.is_empty()).collect();
    let mut hits: Vec<(usize, usize)> = Vec::new();
    for t in &toks {
        if lower.len() < t.len() {
            continue;
        }
        let mut i = 0;
        while i + t.len() <= lower.len() {
            if lower[i..i + t.len()] == **t {
                hits.push((i, i + t.len()));
                i += t.len();
            } else {
                i += 1;
            }
        }
    }
    hits.sort();
    let has_pages = chars.contains(&PAGE_MARK);
    let mut out = Vec::new();
    let mut covered = 0usize;
    for &(p, _) in &hits {
        if p < covered {
            continue;
        }
        if out.len() >= max {
            break;
        }
        let start = p.saturating_sub(40);
        // Don't start mid-word.
        let start = if start == 0 { 0 } else { chars[start..p].iter().position(|c| c.is_whitespace()).map(|i| start + i + 1).unwrap_or(start) };
        // Stop at the next heading so a snippet stays inside its own section.
        let next_heading = chars[p..].iter().position(|&c| c == HEADING_MARK).map(|i| p + i).unwrap_or(chars.len());
        let end = (start + SNIPPET_CHARS).min(chars.len()).min(next_heading);
        covered = end;
        let text: String = chars[start..end].iter().map(|&c| clean(c)).collect();
        let prefix = usize::from(start > 0);
        let mut highlights: Vec<(usize, usize)> =
            hits.iter().filter(|(a, b)| *a >= start && *b <= end).map(|(a, b)| (a - start + prefix, b - start + prefix)).collect();
        highlights.dedup();
        let trimmed = text.trim_end();
        let suffix = if end < chars.len() { "…" } else { "" };
        out.push(Match {
            section: section_at(&chars, p),
            page: has_pages.then(|| 1 + chars[..p].iter().filter(|&&c| c == PAGE_MARK).count() as u32),
            snippet: format!("{}{trimmed}{suffix}", if prefix == 1 { "…" } else { "" }),
            highlights,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn doc(path: &str, fm: Value, body: &str) -> IndexDoc {
        IndexDoc { path: path.into(), frontmatter: fm, body: body.into(), modified: Some("2026-12-13T10:00:00+05:30".into()) }
    }

    fn sample() -> Vec<IndexDoc> {
        vec![
            doc("03-study/Procurement/Account Determination/Account Determination.docx", json!({"type":"chapter","title":"Account Determination","topic":"Procurement"}), "Account Determination\nOBYC maps transaction keys BSX and WRX to G/L accounts.\n"),
            doc("04-sap-notes/1234567.md", json!({"type":"sap-note","note_no":1234567,"title":"OBYC: wrong G/L for GR","component":"MM-IV-LIV","tcodes":["OBYC","MIGO"],"tags":["account-determination"],"found_on":"2026-12-01"}), "## Purpose\nFixes GR posting.\n"),
            doc("04-sap-notes/2902556.md", json!({"type":"sap-note","note_no":2902556,"title":"MIRO tolerance limits","component":"MM-IV-LIV","tcodes":["MIRO"],"found_on":"2026-11-02"}), "Mentions note 1234567 in passing.\n"),
            doc("07-interview/questions/mm-config/gr.md", json!({"type":"question","question":"How does the system find the G/L account for a GR?","topic":"MM-config"}), "## Model answer\nOBYC with BSX/WRX.\n"),
            doc("06-journal/2026/2026-12-13.md", json!({"type":"journal","date":"2026-12-13"}), "Studied release strategy.\n"),
        ]
    }

    #[test]
    fn matches_inside_word_text_carry_section_and_page() {
        let body = "\u{1E}GR/IR clearing\nRun MR11 to clear the GR/IR account.\n\u{0C}\u{1E}Account determination\nOBYC key WRX posts the GR/IR clearing account.\n";
        let idx = SearchIndex::from_docs(&[doc("03-study/Procurement/GRIR/GRIR.docx", json!({"type":"chapter","title":"GRIR"}), body)]);
        let r = idx.query("wrx", &Filters::default(), 0, 10);
        let h = &r.hits[0];
        assert_eq!(h.section.as_deref(), Some("Account determination"));
        assert_eq!(h.page, Some(2));
        let (a, b) = h.highlights[0];
        assert_eq!(h.snippet.chars().skip(a).take(b - a).collect::<String>(), "WRX");
        assert!(!h.snippet.contains('\u{1E}') && !h.snippet.contains('\u{0C}'));
        let r = idx.query("gr ir", &Filters::default(), 0, 10);
        let secs: Vec<_> = r.hits[0].matches.iter().map(|m| m.section.clone().unwrap_or_default()).collect();
        assert_eq!(secs, vec!["GR/IR clearing", "Account determination"]);
        // Markdown headings work the same way, without pages.
        let idx = SearchIndex::from_docs(&[doc("04-sap-notes/n.md", json!({"title":"n"}), "# Intro\ntext\n## Fix\nApply note 123\n")]);
        let h = &idx.query("apply", &Filters::default(), 0, 5).hits[0];
        assert_eq!((h.section.as_deref(), h.page), (Some("Fix"), None));
    }

    #[test]
    fn obyc_finds_chapters_notes_and_questions() {
        let idx = SearchIndex::from_docs(&sample());
        let hits = idx.search("OBYC", &Filters::default(), 20);
        let kinds: Vec<&str> = hits.iter().map(|h| h.kind.as_str()).collect();
        assert!(kinds.contains(&"chapter") && kinds.contains(&"note") && kinds.contains(&"question"), "{kinds:?}");
        assert_eq!(hits[0].kind, "note", "title + tcode boost puts the note first");
        let ch = hits.iter().find(|h| h.kind == "chapter").unwrap();
        assert_eq!(ch.breadcrumb, vec!["03-study", "Procurement", "Account Determination"]);
        let (a, b) = ch.highlights[0];
        assert_eq!(ch.snippet.chars().skip(a).take(b - a).collect::<String>(), "OBYC");
    }

    #[test]
    fn note_number_exact_match_ranks_first() {
        let idx = SearchIndex::from_docs(&sample());
        let hits = idx.search("1234567", &Filters::default(), 10);
        assert_eq!(hits[0].path, "04-sap-notes/1234567.md");
        assert_eq!(hits.len(), 2);
    }

    #[test]
    fn prefix_fuzzy_and_filters() {
        let idx = SearchIndex::from_docs(&sample());
        assert!(!idx.search("toler", &Filters::default(), 10).is_empty(), "prefix");
        assert_eq!(idx.search("tolerance limitz", &Filters::default(), 10)[0].path, "04-sap-notes/2902556.md", "fuzzy");
        let f = Filters { kinds: vec!["note".into()], ..Default::default() };
        assert!(idx.search("OBYC", &f, 10).iter().all(|h| h.kind == "note"));
        let f = Filters { component: Some("MM-IV".into()), from: Some("2026-12-01".into()), ..Default::default() };
        let hits = idx.search("OBYC", &f, 10);
        assert_eq!(hits.len(), 1);
        let f = Filters { tag: Some("account-determination".into()), ..Default::default() };
        assert_eq!(idx.search("gr", &f, 10).len(), 1);
        let f = Filters { topic: Some("procurement".into()), ..Default::default() };
        assert_eq!(idx.search("obyc", &f, 10).len(), 1);
        assert!(idx.search("   ", &Filters::default(), 10).is_empty());
        assert!(idx.search("OBYC nonexistentword", &Filters::default(), 10).is_empty(), "AND semantics");
    }

    #[test]
    fn facets_and_drill_down() {
        let idx = SearchIndex::from_docs(&sample());
        let r = idx.query("OBYC", &Filters::default(), 0, 1);
        assert_eq!(r.total, 3);
        assert_eq!(r.hits.len(), 1);
        assert_eq!(r.facets.kind.get("note"), Some(&1));
        assert_eq!(r.facets.kind.get("chapter"), Some(&1));
        assert_eq!(r.facets.chapter.get("Procurement > Account Determination"), Some(&1));
        assert_eq!(r.facets.tcode.get("OBYC"), Some(&1));
        assert_eq!(r.facets.component.get("MM-IV-LIV"), Some(&1));
        // Browse with no keywords: every note, newest first, drillable by t-code.
        let f = Filters { kinds: vec!["note".into()], ..Default::default() };
        let r = idx.query("", &f, 0, 10);
        assert_eq!(r.total, 2);
        assert_eq!(r.hits[0].path, "04-sap-notes/1234567.md");
        assert_eq!(r.facets.tcode.get("MIRO"), Some(&1));
        let f = Filters { tcode: Some("miro".into()), ..Default::default() };
        assert_eq!(idx.query("", &f, 0, 10).total, 1);
        let f = Filters { topic: Some("Procurement".into()), chapter: Some("account determination".into()), ..Default::default() };
        assert_eq!(idx.query("", &f, 0, 10).total, 1);
        assert_eq!(idx.query("", &Filters::default(), 0, 10).facets.month.get("2026-12"), Some(&4));
    }

    #[test]
    fn incremental_updates() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        v.write_text("05-links/a.md", "---\ntype: link\ntitle: Pricing procedure\n---\n", None).unwrap();
        let mut idx = SearchIndex::build(&v);
        assert_eq!(idx.len(), 1);
        v.write_text("05-links/a.md", "---\ntype: link\ntitle: Release strategy\n---\n", None).unwrap();
        v.write_text("05-links/b.md", "---\ntype: link\ntitle: Pricing again\n---\n", None).unwrap();
        idx.update_paths(&v, &["05-links/a.md".into(), "05-links/b.md".into()]);
        assert_eq!(idx.search("pricing", &Filters::default(), 10).len(), 1);
        assert_eq!(idx.search("release", &Filters::default(), 10).len(), 1);
        std::fs::remove_file(v.abs("05-links/b.md").unwrap()).unwrap();
        idx.update_paths(&v, &["05-links/b.md".into()]);
        assert!(idx.search("pricing", &Filters::default(), 10).is_empty());
        assert_eq!(idx.len(), 1);
    }

    #[test]
    fn five_thousand_files_under_200ms() {
        let words = ["purchase", "order", "vendor", "material", "plant", "valuation", "class", "movement", "type", "release", "strategy", "pricing", "condition", "schema", "invoice", "tolerance", "batch", "stock", "transfer", "consignment"];
        let mut docs = Vec::new();
        for i in 0..5000 {
            let body: String = (0..120).map(|j| words[(i * 7 + j * 13) % words.len()]).collect::<Vec<_>>().join(" ");
            let body = if i % 50 == 0 { format!("{body} OBYC BSX") } else { body };
            docs.push(doc(&format!("03-study/t{}/c{i}/c{i}.md", i % 20), json!({"type":"chapter","title":format!("Chapter {i}")}), &body));
        }
        docs.push(doc("04-sap-notes/1234567.md", json!({"type":"sap-note","note_no":1234567,"title":"x"}), ""));
        let idx = SearchIndex::from_docs(&docs);
        let t0 = std::time::Instant::now();
        let hits = idx.search("OBYC", &Filters::default(), 50);
        let fuzzy = idx.search("valuaton", &Filters::default(), 50);
        let note = idx.search("1234567", &Filters::default(), 50);
        let took = t0.elapsed();
        assert_eq!(hits.len(), 50);
        assert!(!fuzzy.is_empty());
        assert_eq!(note[0].path, "04-sap-notes/1234567.md");
        let budget = if cfg!(debug_assertions) { 1500 } else { 200 };
        assert!(took.as_millis() < budget, "3 searches took {took:?}");
    }
}
