//! Lock-screen PIN and GitHub token (spec 6.1, 14).
//!
//! - PIN: Argon2id hash (PHC string).
//! - Token: XChaCha20-Poly1305 with a key derived from the PIN (Argon2id, own salt),
//!   so the token can only be read after a correct PIN.
//! - Lockout: after 5 wrong PINs, 30 s cool-down, doubling per further failure, max 5 min.
//! Stored in `<app data>/secrets.json`, on this device only, never in the data repo.
use crate::error::{HubError, Result};
use crate::vault::write_atomic;
use argon2::password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chacha20poly1305::aead::{Aead, AeadCore, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const FREE_ATTEMPTS: u32 = 5;
pub const FIRST_COOLDOWN_S: u64 = 30;
pub const MAX_COOLDOWN_S: u64 = 300;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct Stored {
    pin_hash: Option<String>,
    key_salt: Option<String>,
    token_nonce: Option<String>,
    token_ct: Option<String>,
    failed_attempts: u32,
    locked_until: Option<i64>,
}

/// Secret string that is wiped from memory on drop and never printed.
#[derive(Clone, Default)]
pub struct Secret(String);
impl Secret {
    pub fn new(s: impl Into<String>) -> Self {
        Secret(s.into())
    }
    pub fn expose(&self) -> &str {
        &self.0
    }
}
impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(***)")
    }
}
impl Drop for Secret {
    fn drop(&mut self) {
        // Best effort wipe.
        unsafe {
            for b in self.0.as_bytes_mut() {
                std::ptr::write_volatile(b, 0);
            }
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LockState {
    pub pin_set: bool,
    pub token_set: bool,
    pub failed_attempts: u32,
    /// Seconds until another PIN attempt is allowed (0 = now).
    pub cooldown_s: u64,
}

pub struct SecretStore {
    path: PathBuf,
}

fn validate_pin(pin: &str) -> Result<()> {
    if pin.chars().count() < 4 {
        return Err(HubError::Invalid("Use at least 4 characters for the PIN".into()));
    }
    Ok(())
}

fn derive_key(pin: &str, salt_b64: &str) -> Result<[u8; 32]> {
    let salt = B64.decode(salt_b64).map_err(|_| HubError::Invalid("Corrupt secrets file".into()))?;
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(pin.as_bytes(), &salt, &mut key)
        .map_err(|e| HubError::Invalid(format!("Key derivation failed: {e}")))?;
    Ok(key)
}

fn cooldown_for(failures: u32) -> u64 {
    if failures < FREE_ATTEMPTS {
        return 0;
    }
    let extra = (failures - FREE_ATTEMPTS).min(10);
    (FIRST_COOLDOWN_S << extra).min(MAX_COOLDOWN_S)
}

impl SecretStore {
    pub fn new(app_dir: &Path) -> Self {
        SecretStore { path: app_dir.join("secrets.json") }
    }

    fn load(&self) -> Stored {
        std::fs::read_to_string(&self.path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }

    fn save(&self, s: &Stored) -> Result<()> {
        write_atomic(&self.path, serde_json::to_string(s)?.as_bytes())
    }

    pub fn state(&self, now_unix: i64) -> LockState {
        let s = self.load();
        LockState {
            pin_set: s.pin_hash.is_some(),
            token_set: s.token_ct.is_some(),
            failed_attempts: s.failed_attempts,
            cooldown_s: s.locked_until.map(|t| (t - now_unix).max(0) as u64).unwrap_or(0),
        }
    }

    /// First run, PIN reset (after the token proved ownership) and token replacement all end here.
    pub fn set_pin_and_token(&self, pin: &str, token: Option<&str>) -> Result<()> {
        validate_pin(pin)?;
        let salt = SaltString::generate(&mut OsRng);
        let hash = Argon2::default()
            .hash_password(pin.as_bytes(), &salt)
            .map_err(|e| HubError::Invalid(format!("Could not hash PIN: {e}")))?
            .to_string();
        let mut key_salt = [0u8; 16];
        use argon2::password_hash::rand_core::RngCore;
        OsRng.fill_bytes(&mut key_salt);
        let key_salt = B64.encode(key_salt);
        let mut s = Stored { pin_hash: Some(hash), key_salt: Some(key_salt.clone()), ..Default::default() };
        if let Some(t) = token {
            let key = derive_key(pin, &key_salt)?;
            let cipher = XChaCha20Poly1305::new(&key.into());
            let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
            let ct = cipher.encrypt(&nonce, t.as_bytes()).map_err(|_| HubError::Invalid("Encryption failed".into()))?;
            s.token_nonce = Some(B64.encode(nonce));
            s.token_ct = Some(B64.encode(ct));
        }
        self.save(&s)
    }

    /// Check the PIN. On success returns the decrypted token (if one is stored).
    pub fn unlock(&self, pin: &str, now_unix: i64) -> Result<Option<Secret>> {
        let mut s = self.load();
        let Some(hash) = s.pin_hash.clone() else {
            return Err(HubError::Invalid("No PIN set yet".into()));
        };
        if let Some(until) = s.locked_until {
            if until > now_unix {
                return Err(HubError::LockedOut { seconds: (until - now_unix) as u64 });
            }
        }
        let parsed = PasswordHash::new(&hash).map_err(|_| HubError::Invalid("Corrupt secrets file".into()))?;
        if Argon2::default().verify_password(pin.as_bytes(), &parsed).is_err() {
            s.failed_attempts += 1;
            let cd = cooldown_for(s.failed_attempts);
            s.locked_until = (cd > 0).then_some(now_unix + cd as i64);
            self.save(&s)?;
            if cd > 0 {
                return Err(HubError::LockedOut { seconds: cd });
            }
            return Err(HubError::IncorrectPin { attempts_left_before_cooldown: FREE_ATTEMPTS - s.failed_attempts });
        }
        if s.failed_attempts > 0 || s.locked_until.is_some() {
            s.failed_attempts = 0;
            s.locked_until = None;
            self.save(&s)?;
        }
        self.decrypt_token(&s, pin)
    }

    fn decrypt_token(&self, s: &Stored, pin: &str) -> Result<Option<Secret>> {
        let (Some(salt), Some(nonce), Some(ct)) = (&s.key_salt, &s.token_nonce, &s.token_ct) else { return Ok(None) };
        let key = derive_key(pin, salt)?;
        let cipher = XChaCha20Poly1305::new(&key.into());
        let nonce = B64.decode(nonce).map_err(|_| HubError::Invalid("Corrupt secrets file".into()))?;
        let ct = B64.decode(ct).map_err(|_| HubError::Invalid("Corrupt secrets file".into()))?;
        let pt = cipher
            .decrypt(XNonce::from_slice(&nonce), ct.as_ref())
            .map_err(|_| HubError::Invalid("Stored token could not be decrypted; enter it again".into()))?;
        Ok(Some(Secret::new(String::from_utf8_lossy(&pt).into_owned())))
    }

    pub fn change_pin(&self, old_pin: &str, new_pin: &str, now_unix: i64) -> Result<()> {
        let token = self.unlock(old_pin, now_unix)?;
        self.set_pin_and_token(new_pin, token.as_ref().map(|t| t.expose()))
    }

    /// Replace the GitHub token (requires the current PIN).
    pub fn replace_token(&self, pin: &str, token: &str, now_unix: i64) -> Result<()> {
        self.unlock(pin, now_unix)?;
        self.set_pin_and_token(pin, Some(token))
    }

    pub fn clear(&self) -> Result<()> {
        if self.path.exists() {
            std::fs::remove_file(&self.path)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pin_and_token() {
        let d = tempfile::tempdir().unwrap();
        let s = SecretStore::new(d.path());
        assert!(!s.state(0).pin_set);
        s.set_pin_and_token("2580", Some("github_pat_abc")).unwrap();
        let raw = std::fs::read_to_string(d.path().join("secrets.json")).unwrap();
        assert!(!raw.contains("github_pat_abc") && !raw.contains("2580"));
        let t = s.unlock("2580", 0).unwrap().unwrap();
        assert_eq!(t.expose(), "github_pat_abc");
        assert!(format!("{t:?}").contains("***"));
        s.change_pin("2580", "1357", 0).unwrap();
        assert!(s.unlock("2580", 0).is_err());
        assert_eq!(s.unlock("1357", 0).unwrap().unwrap().expose(), "github_pat_abc");
        s.replace_token("1357", "github_pat_new", 0).unwrap();
        assert_eq!(s.unlock("1357", 0).unwrap().unwrap().expose(), "github_pat_new");
        assert!(s.set_pin_and_token("12", None).is_err());
    }

    #[test]
    fn lockout_schedule() {
        assert_eq!(cooldown_for(4), 0);
        assert_eq!(cooldown_for(5), 30);
        assert_eq!(cooldown_for(6), 60);
        assert_eq!(cooldown_for(7), 120);
        assert_eq!(cooldown_for(8), 240);
        assert_eq!(cooldown_for(9), 300);
        assert_eq!(cooldown_for(40), 300);

        let d = tempfile::tempdir().unwrap();
        let s = SecretStore::new(d.path());
        s.set_pin_and_token("2580", None).unwrap();
        for i in 1..=4 {
            match s.unlock("0000", 100).unwrap_err() {
                HubError::IncorrectPin { attempts_left_before_cooldown } => assert_eq!(attempts_left_before_cooldown, 5 - i),
                e => panic!("{e:?}"),
            }
        }
        assert!(matches!(s.unlock("0000", 100), Err(HubError::LockedOut { seconds: 30 })));
        // Even the right PIN is refused during the cool-down.
        assert!(matches!(s.unlock("2580", 110), Err(HubError::LockedOut { seconds: 20 })));
        assert_eq!(s.state(110).cooldown_s, 20);
        assert!(matches!(s.unlock("0000", 131), Err(HubError::LockedOut { seconds: 60 })));
        assert!(s.unlock("2580", 200).unwrap().is_none());
        assert_eq!(s.state(200).failed_attempts, 0);
    }
}
