use serde::Serialize;

/// Errors surfaced to the front end. `kind` is stable and machine-readable;
/// `message` is plain language and safe to show (never contains secrets).
#[derive(Debug, thiserror::Error)]
pub enum HubError {
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    AlreadyExists(String),
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    TooLarge(String),
    #[error("The app is locked")]
    Locked,
    #[error("Incorrect PIN")]
    IncorrectPin { attempts_left_before_cooldown: u32 },
    #[error("Too many attempts. Try again in {seconds} s")]
    LockedOut { seconds: u64 },
    #[error("{0}")]
    Sync(String),
    #[error("File error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Git error: {0}")]
    Git(#[from] git2::Error),
    #[error("Could not read YAML: {0}")]
    Yaml(#[from] serde_yaml::Error),
    #[error("Could not read JSON: {0}")]
    Json(#[from] serde_json::Error),
}

impl HubError {
    pub fn kind(&self) -> &'static str {
        match self {
            HubError::NotFound(_) => "not_found",
            HubError::AlreadyExists(_) => "already_exists",
            HubError::Invalid(_) => "invalid",
            HubError::TooLarge(_) => "too_large",
            HubError::Locked => "locked",
            HubError::IncorrectPin { .. } => "incorrect_pin",
            HubError::LockedOut { .. } => "locked_out",
            HubError::Sync(_) => "sync",
            HubError::Io(e) if e.kind() == std::io::ErrorKind::NotFound => "not_found",
            HubError::Io(_) => "io",
            HubError::Git(_) => "git",
            HubError::Yaml(_) => "yaml",
            HubError::Json(_) => "json",
        }
    }
}

impl Serialize for HubError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = s.serialize_struct("HubError", 3)?;
        st.serialize_field("kind", self.kind())?;
        st.serialize_field("message", &self.to_string())?;
        let seconds = match self {
            HubError::LockedOut { seconds } => Some(*seconds),
            _ => None,
        };
        st.serialize_field("seconds", &seconds)?;
        st.end()
    }
}

pub type Result<T> = std::result::Result<T, HubError>;
