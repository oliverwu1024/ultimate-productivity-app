//! §16 — TOTP (RFC 6238) helpers for admin two-factor auth.
//!
//! Generates 20-byte random secrets, encodes/decodes to base32 for storage
//! and otpauth:// URIs, and verifies user-supplied 6-digit codes against
//! the current 30-second window (with a ±1 step allowance for clock drift).

use base32::Alphabet;
use rand::Rng;
use totp_rs::{Algorithm, Builder, Totp};

/// Length of a freshly generated TOTP seed. 20 bytes is the SHA-1 / 6-digit
/// default in every authenticator app (Google Authenticator, Authy, 1Password).
const SECRET_LEN: usize = 20;

/// Allowed steps before/after the current 30s window. `1` lets a code from
/// the previous step (up to 30s old) still validate — covers normal phone /
/// server clock drift without making brute-force meaningfully easier.
const SKEW_STEPS: u16 = 1;

const STEP_SECONDS: u64 = 30;
const DIGITS: u8 = 6;
const ALPHABET: Alphabet = Alphabet::Rfc4648 { padding: false };

/// Issuer string baked into the provisioning URI so authenticator apps
/// group the entry under "Ultiq" alongside other accounts.
pub const ISSUER: &str = "Ultiq";

/// Generate a fresh 20-byte TOTP seed.
pub fn generate_secret() -> Vec<u8> {
    let mut buf = vec![0u8; SECRET_LEN];
    rand::rng().fill_bytes(&mut buf);
    buf
}

pub fn encode_b32(bytes: &[u8]) -> String {
    base32::encode(ALPHABET, bytes)
}

pub fn decode_b32(s: &str) -> Option<Vec<u8>> {
    base32::decode(ALPHABET, s)
}

fn build_totp(secret: Vec<u8>, account: Option<String>) -> Option<Totp> {
    Builder::new()
        .with_algorithm(Algorithm::SHA1)
        .with_digits(DIGITS)
        .with_skew(SKEW_STEPS)
        .with_step_duration(STEP_SECONDS)
        .with_secret(secret)
        .with_issuer(Some(ISSUER))
        .with_account_name(account.unwrap_or_default())
        .build()
        .ok()
}

/// Build the standard `otpauth://totp/Ultiq:<account>?secret=...` URI.
/// Authenticator apps render the QR for this directly.
pub fn provisioning_uri(secret: &[u8], account: &str) -> Option<String> {
    let totp = build_totp(secret.to_vec(), Some(account.to_string()))?;
    totp.to_url().ok()
}

/// Verify a 6-digit code against the current TOTP window (±1 step).
/// Returns false on invalid code OR on any TOTP-construction error
/// (corrupted secret bytes, etc.) — callers should treat false as "no."
pub fn verify(secret: &[u8], code: &str) -> bool {
    let Some(totp) = build_totp(secret.to_vec(), None) else {
        return false;
    };
    totp.check_current(code).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn current_code_verifies_and_wrong_code_does_not() {
        let secret = generate_secret();
        let code = build_totp(secret.clone(), None)
            .unwrap()
            .generate_current()
            .to_string();
        assert_eq!(code.len(), 6);
        assert!(verify(&secret, &code));
        let wrong = format!("{:06}", (code.parse::<u32>().unwrap() + 1) % 1_000_000);
        assert!(!verify(&secret, &wrong));
        assert!(!verify(&secret, "abc"));
    }

    #[test]
    fn rfc6238_sha1_vector() {
        // RFC 6238 appendix B: secret "12345678901234567890", T=59 → 94287082 (8 digits);
        // the 6-digit truncation is the last six digits.
        let totp = build_totp(b"12345678901234567890".to_vec(), None).unwrap();
        assert_eq!(totp.generate(59).to_string(), "287082");
    }

    #[test]
    fn provisioning_uri_has_issuer_account_and_secret() {
        let secret = generate_secret();
        let uri = provisioning_uri(&secret, "a@b.com").unwrap();
        assert!(uri.starts_with("otpauth://totp/Ultiq:a%40b.com?"), "{uri}");
        assert!(uri.contains(&format!("secret={}", encode_b32(&secret))));
        assert!(uri.contains("issuer=Ultiq"));
        assert_eq!(decode_b32(&encode_b32(&secret)).unwrap(), secret);
    }
}
