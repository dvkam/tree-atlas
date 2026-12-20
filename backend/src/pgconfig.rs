//! PostgreSQL connection settings for both binaries.
//!
//! `DATABASE_URL` is one way; it needs a password with `@`, `:`, `/`, `%`, `#` or spaces to be
//! percent-encoded. The other way takes each part as it is, from the libpq variables `PGHOST`,
//! `PGPORT`, `PGUSER`, `PGPASSWORD` (or `PGPASSWORD_FILE`, e.g. a Docker secret) and
//! `PGDATABASE`, so any password works without encoding.

use anyhow::{Context, Result, bail};
use std::time::Duration;
use tokio_postgres::Config;

/// Builds the client configuration. `env` looks up a variable; `DATABASE_URL` wins when set.
pub fn from_env(env: impl Fn(&str) -> Option<String>) -> Result<Config> {
    let get = |key: &str| env(key).filter(|v| !v.is_empty());
    let mut config = if let Some(url) = get("DATABASE_URL") {
        url.parse::<Config>().context("invalid DATABASE_URL")?
    } else {
        let Some(host) = get("PGHOST") else {
            bail!(
                "set DATABASE_URL, or PGHOST, PGUSER, PGPASSWORD (or PGPASSWORD_FILE) and \
                 PGDATABASE; there is no default"
            );
        };
        let user = get("PGUSER").context("PGUSER is required with PGHOST")?;
        let mut config = Config::new();
        config.host(&host);
        config.user(&user);
        config.port(match get("PGPORT") {
            Some(port) => port.parse().context("invalid PGPORT")?,
            None => 5432,
        });
        config.dbname(get("PGDATABASE").unwrap_or(user));
        let password = match (get("PGPASSWORD"), get("PGPASSWORD_FILE")) {
            (Some(password), _) => Some(password),
            (None, Some(path)) => Some(
                std::fs::read_to_string(&path)
                    .with_context(|| format!("reading PGPASSWORD_FILE {path}"))?
                    .trim_end_matches(['\n', '\r'])
                    .to_owned(),
            ),
            (None, None) => None,
        };
        if let Some(password) = password {
            config.password(password);
        }
        config
    };
    if config.get_connect_timeout().is_none() {
        config.connect_timeout(Duration::from_secs(10));
    }
    Ok(config)
}

/// [`from_env`] over the process environment, with `DATABASE_URL` possibly given on the command
/// line instead.
pub fn from_process(database_url: Option<String>) -> Result<Config> {
    from_env(|key| {
        if key == "DATABASE_URL" {
            database_url.clone()
        } else {
            std::env::var(key).ok()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        move |key| map.get(key).cloned()
    }

    #[test]
    fn takes_any_password_from_separate_variables() {
        let password = "p@ss:w/o%r#d x";
        let config = from_env(env(&[
            ("PGHOST", "db"),
            ("PGPORT", "5433"),
            ("PGUSER", "tree_atlas"),
            ("PGPASSWORD", password),
            ("PGDATABASE", "atlas"),
        ]))
        .unwrap();
        assert_eq!(config.get_password(), Some(password.as_bytes()));
        assert_eq!(config.get_user(), Some("tree_atlas"));
        assert_eq!(config.get_dbname(), Some("atlas"));
        assert_eq!(config.get_ports(), &[5433]);
    }

    #[test]
    fn reads_a_password_file() {
        let path = std::env::temp_dir().join(format!("pgpass-{}", std::process::id()));
        std::fs::write(&path, "s3cr@t/#%:\n").unwrap();
        let config = from_env(env(&[
            ("PGHOST", "db"),
            ("PGUSER", "u"),
            ("PGPASSWORD_FILE", path.to_str().unwrap()),
        ]))
        .unwrap();
        assert_eq!(config.get_password(), Some("s3cr@t/#%:".as_bytes()));
        assert_eq!(config.get_dbname(), Some("u"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn prefers_the_url_and_decodes_its_password() {
        let config = from_env(env(&[
            (
                "DATABASE_URL",
                "postgres://u:p%40ss%3Aw%2Fo%25r%23d%20x@h:6000/d",
            ),
            ("PGHOST", "ignored"),
        ]))
        .unwrap();
        assert_eq!(config.get_password(), Some("p@ss:w/o%r#d x".as_bytes()));
        assert_eq!(config.get_ports(), &[6000]);
    }

    #[test]
    fn has_no_default() {
        assert!(from_env(env(&[])).is_err());
        assert!(from_env(env(&[("PGHOST", "db")])).is_err());
    }
}
