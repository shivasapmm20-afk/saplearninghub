//! Settings that sync between machines live in `_settings/*.md` (spec 7).
//! Device-only settings (where the data folder is, which remote) live in the
//! app data dir as `device.json`. Secrets are in `secrets.rs`, never here.
use crate::error::{HubError, Result};
use crate::frontmatter::str_field;
use crate::paths::sanitize_file_name;
use crate::vault::{write_atomic, Vault};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

pub const SECTIONS: &[&str] = &["profile", "appearance", "launchpad", "sync", "lock", "layouts"];
pub const MAX_WALLPAPERS: usize = 5;
pub const DEFAULT_NAME: &str = "Shiva Arul";

fn section_path(section: &str) -> Result<String> {
    if !SECTIONS.contains(&section) {
        return Err(HubError::Invalid(format!("Unknown settings section {section}")));
    }
    Ok(format!("_settings/{section}.md"))
}

/// Allowed values per field, so a typo from the UI never lands in a file.
fn validate(section: &str, key: &str, v: &Value) -> Result<()> {
    let bad = |msg: &str| Err(HubError::Invalid(format!("{section}.{key}: {msg}")));
    let one_of = |opts: &[&str]| match v.as_str() {
        Some(s) if opts.contains(&s) => Ok(()),
        _ => bad(&format!("must be one of {}", opts.join(", "))),
    };
    match (section, key) {
        ("appearance", "home_layout") => one_of(&["metro", "sidenav"]),
        ("appearance", "theme") => one_of(&["light", "dark", "system"]),
        ("appearance", "font_size") => one_of(&["s", "m", "l"]),
        ("appearance", "density") => one_of(&["compact", "comfortable"]),
        ("appearance", "accent") => match v.as_str() {
            Some(s) if s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit()) => Ok(()),
            _ => bad("must be a colour like #0FA3A3"),
        },
        ("lock", "auto_lock_minutes") => match v.as_u64() {
            Some(0 | 5 | 15 | 30 | 60) => Ok(()),
            _ => bad("must be 0 (off), 5, 15, 30 or 60"),
        },
        ("lock", "wallpaper_interval_s") => match v.as_u64() {
            Some(3..=60) => Ok(()),
            _ => bad("must be between 3 and 60 seconds"),
        },
        ("lock", "wallpapers") => bad("use the wallpaper commands"),
        ("profile", "photo") => bad("use the profile photo commands"),
        ("sync", "push_delay_s") => match v.as_u64() {
            Some(1..=600) => Ok(()),
            _ => bad("must be between 1 and 600 seconds"),
        },
        ("sync", "pull_interval_s") => match v.as_u64() {
            Some(15..=3600) => Ok(()),
            _ => bad("must be between 15 and 3600 seconds"),
        },
        ("profile", "display_name") => match v.as_str() {
            Some(s) if !s.trim().is_empty() => Ok(()),
            _ => bad("can't be empty"),
        },
        (_, "type") => bad("is fixed"),
        _ => Ok(()),
    }
}

pub fn get(v: &Vault, section: &str) -> Result<Value> {
    let rel = section_path(section)?;
    if !v.exists(&rel) {
        crate::seed::ensure_structure(v)?;
    }
    Ok(v.read(&rel)?.frontmatter)
}

pub fn update(v: &Vault, section: &str, patch: &Map<String, Value>) -> Result<Value> {
    let rel = section_path(section)?;
    for (k, val) in patch {
        validate(section, k, val)?;
    }
    if !v.exists(&rel) {
        crate::seed::ensure_structure(v)?;
    }
    v.set_fields(&rel, patch)?;
    Ok(v.read(&rel)?.frontmatter)
}

pub fn display_name(v: &Vault) -> String {
    get(v, "profile")
        .ok()
        .and_then(|fm| str_field(&fm, "display_name").map(|s| s.trim().to_string()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_NAME.to_string())
}

// ---------------- profile photo ----------------

pub const MAX_PHOTO_BYTES: u64 = 8 * 1024 * 1024;

/// The profile photo, as a path relative to the data folder, if one is set and present.
pub fn profile_photo(v: &Vault) -> Option<String> {
    let fm = get(v, "profile").ok()?;
    let name = str_field(&fm, "photo")?.trim().to_string();
    let p = format!("_settings/profile/{name}");
    (!name.is_empty() && v.exists(&p)).then_some(p)
}

fn save_photo_name(v: &Vault, name: Option<&str>) -> Result<()> {
    let mut m = Map::new();
    m.insert("photo".into(), name.map(Value::from).unwrap_or(Value::Null));
    v.set_fields("_settings/profile.md", &m)?;
    Ok(())
}

/// Copy an image in as the profile photo (replacing any old one, which goes to the bin).
pub fn set_profile_photo(v: &Vault, source: &Path) -> Result<String> {
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif") {
        return Err(HubError::Invalid("Pick a picture (png, jpg or webp)".into()));
    }
    if std::fs::metadata(source)?.len() > MAX_PHOTO_BYTES {
        return Err(HubError::TooLarge("That picture is over 8 MB. Pick a smaller one.".into()));
    }
    let bytes = std::fs::read(source)?;
    let old = profile_photo(v);
    let dir = v.abs("_settings/profile")?;
    std::fs::create_dir_all(&dir)?;
    let target = crate::paths::unique_path(&dir, "photo", &ext, "-");
    let rel = v.rel(&target);
    v.write_bytes(&rel, &bytes, None)?;
    save_photo_name(v, Some(&target.file_name().unwrap().to_string_lossy()))?;
    if let Some(o) = old {
        let _ = v.trash(&o);
    }
    Ok(rel)
}

pub fn remove_profile_photo(v: &Vault) -> Result<()> {
    let old = profile_photo(v);
    save_photo_name(v, None)?;
    if let Some(o) = old {
        v.trash(&o)?;
    }
    Ok(())
}

// ---------------- wallpapers ----------------

fn wallpaper_list(v: &Vault) -> Result<Vec<String>> {
    let fm = get(v, "lock")?;
    Ok(fm["wallpapers"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default())
}

fn save_wallpaper_list(v: &Vault, list: &[String]) -> Result<()> {
    let mut m = Map::new();
    m.insert("wallpapers".into(), Value::from(list.to_vec()));
    v.set_fields("_settings/lock.md", &m)?;
    Ok(())
}

/// Wallpapers in carousel order, as paths relative to the data folder (missing files dropped).
pub fn wallpapers(v: &Vault) -> Result<Vec<String>> {
    Ok(wallpaper_list(v)?
        .into_iter()
        .map(|n| format!("_settings/wallpapers/{n}"))
        .filter(|p| v.exists(p))
        .collect())
}

pub fn add_wallpaper(v: &Vault, source: &Path) -> Result<Vec<String>> {
    let mut list: Vec<String> = wallpapers(v)?.into_iter().map(|p| p.rsplit('/').next().unwrap().to_string()).collect();
    if list.len() >= MAX_WALLPAPERS {
        return Err(HubError::Invalid("Maximum 5 wallpapers".into()));
    }
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif") {
        return Err(HubError::Invalid("Wallpapers must be images (png, jpg, webp)".into()));
    }
    let bytes = std::fs::read(source)?;
    let stem = sanitize_file_name(source.file_stem().and_then(|s| s.to_str()).unwrap_or("wallpaper"));
    let dir = v.abs("_settings/wallpapers")?;
    std::fs::create_dir_all(&dir)?;
    let target = crate::paths::unique_path(&dir, &stem, &ext, "-");
    v.write_bytes(&v.rel(&target), &bytes, None)?;
    list.push(target.file_name().unwrap().to_string_lossy().into_owned());
    save_wallpaper_list(v, &list)?;
    wallpapers(v)
}

pub fn remove_wallpaper(v: &Vault, rel: &str) -> Result<Vec<String>> {
    let name = rel.rsplit('/').next().unwrap_or(rel).to_string();
    let list: Vec<String> = wallpaper_list(v)?.into_iter().filter(|n| *n != name).collect();
    save_wallpaper_list(v, &list)?;
    let p = format!("_settings/wallpapers/{name}");
    if v.exists(&p) {
        v.trash(&p)?;
    }
    wallpapers(v)
}

pub fn reorder_wallpapers(v: &Vault, ordered: &[String]) -> Result<Vec<String>> {
    let current = wallpaper_list(v)?;
    let names: Vec<String> = ordered.iter().map(|p| p.rsplit('/').next().unwrap_or(p).to_string()).collect();
    let mut sorted_a = names.clone();
    let mut sorted_b = current.clone();
    sorted_a.sort();
    sorted_b.sort();
    if sorted_a != sorted_b {
        return Err(HubError::Invalid("Reorder must list the same wallpapers".into()));
    }
    save_wallpaper_list(v, &names)?;
    wallpapers(v)
}

// ---------------- device-only config ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct DeviceConfig {
    /// Local data folder (the Git working copy).
    pub data_dir: Option<PathBuf>,
    /// `owner/name` of the data repo on GitHub.
    pub repo: Option<String>,
    /// Remote URL override (tests, GitHub Enterprise). Defaults to https://github.com/<repo>.git
    pub remote_url: Option<String>,
    pub setup_complete: bool,
    /// Folder for files over 50 MB (normally Google Drive). None = find Google Drive automatically.
    #[serde(default)]
    pub large_dir: Option<PathBuf>,
}

impl DeviceConfig {
    pub fn load(app_dir: &Path) -> DeviceConfig {
        std::fs::read_to_string(app_dir.join("device.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }
    pub fn save(&self, app_dir: &Path) -> Result<()> {
        write_atomic(&app_dir.join("device.json"), serde_json::to_string_pretty(self)?.as_bytes())
    }
    /// The large files folder in use: the chosen one, else Google Drive if installed.
    pub fn large_folder(&self) -> Option<PathBuf> {
        crate::large::resolve_folder(self.large_dir.as_deref()).path.map(PathBuf::from)
    }
    pub fn remote(&self) -> Option<String> {
        self.remote_url.clone().or_else(|| self.repo.as_ref().map(|r| format!("https://github.com/{r}.git")))
    }
}

/// Default local folder (spec 4): `D:\SAP-Learning-Hub` if a D: drive exists,
/// else `<home>/SAP-Learning-Hub`.
pub fn default_data_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if Path::new("D:\\").exists() {
            return PathBuf::from("D:\\SAP-Learning-Hub");
        }
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join("SAP-Learning-Hub")
}

#[cfg(test)]
mod photo_tests {
    use super::*;

    #[test]
    fn profile_photo_set_replace_remove() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        crate::seed::ensure_structure(&v).unwrap();
        assert_eq!(profile_photo(&v), None);
        let a = d.path().join("me.png");
        std::fs::write(&a, b"png").unwrap();
        let p1 = set_profile_photo(&v, &a).unwrap();
        assert_eq!(profile_photo(&v), Some(p1.clone()));
        let p2 = set_profile_photo(&v, &a).unwrap();
        assert_eq!(profile_photo(&v), Some(p2.clone()));
        assert!(!v.exists(&p1) || p1 == p2);
        assert!(set_profile_photo(&v, &d.path().join("x.txt")).is_err());
        remove_profile_photo(&v).unwrap();
        assert_eq!(profile_photo(&v), None);
        assert!(update(&v, "profile", &serde_json::from_str(r#"{"photo":"x.png"}"#).unwrap()).is_err());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn setup() -> (tempfile::TempDir, Vault) {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path().join("data"));
        crate::seed::ensure_structure(&v).unwrap();
        (d, v)
    }

    #[test]
    fn update_and_validate() {
        let (_d, v) = setup();
        let mut m = Map::new();
        m.insert("theme".into(), json!("dark"));
        m.insert("home_layout".into(), json!("sidenav"));
        let fm = update(&v, "appearance", &m).unwrap();
        assert_eq!(fm["theme"], "dark");
        assert_eq!(fm["accent"], "#0FA3A3");
        let raw = v.read("_settings/appearance.md").unwrap().raw;
        assert!(raw.contains("# light | dark | system"));
        let mut bad = Map::new();
        bad.insert("theme".into(), json!("neon"));
        assert!(update(&v, "appearance", &bad).is_err());
        assert!(get(&v, "secrets").is_err());
        assert_eq!(display_name(&v), "Shiva Arul");
    }

    #[test]
    fn wallpapers_max_five() {
        let (d, v) = setup();
        for i in 0..5 {
            let p = d.path().join(format!("w{i}.jpg"));
            std::fs::write(&p, b"jpg").unwrap();
            add_wallpaper(&v, &p).unwrap();
        }
        let p = d.path().join("six.jpg");
        std::fs::write(&p, b"jpg").unwrap();
        assert_eq!(add_wallpaper(&v, &p).unwrap_err().to_string(), "Maximum 5 wallpapers");
        let list = wallpapers(&v).unwrap();
        assert_eq!(list.len(), 5);
        let mut rev = list.clone();
        rev.reverse();
        assert_eq!(reorder_wallpapers(&v, &rev).unwrap(), rev);
        let left = remove_wallpaper(&v, &list[0]).unwrap();
        assert_eq!(left.len(), 4);
        assert!(add_wallpaper(&v, &p).is_ok());
    }

    #[test]
    fn device_config_round_trip() {
        let d = tempfile::tempdir().unwrap();
        let c = DeviceConfig { data_dir: Some("x".into()), repo: Some("me/sap-learning-hub".into()), remote_url: None, setup_complete: true , large_dir: None};
        c.save(d.path()).unwrap();
        assert_eq!(DeviceConfig::load(d.path()), c);
        assert_eq!(c.remote().unwrap(), "https://github.com/me/sap-learning-hub.git");
    }
}
