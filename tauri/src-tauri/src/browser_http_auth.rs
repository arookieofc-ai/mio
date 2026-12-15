use std::collections::{HashMap, HashSet};
use tauri::Url;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BrowserHttpAuthCredentials {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Clone)]
struct PageHttpAuthCredentials {
    origin: Option<String>,
    username: String,
    password: String,
    attempted_challenges: HashSet<String>,
}

#[derive(Default)]
pub struct BrowserHttpAuthState {
    credentials: HashMap<String, PageHttpAuthCredentials>,
    top_level_origins: HashMap<String, Option<String>>,
}

pub fn browser_http_origin(url: &Url) -> Option<String> {
    if url.scheme() != "http" && url.scheme() != "https" {
        return None;
    }
    if url.host_str().is_none() {
        return None;
    }
    Some(url.origin().ascii_serialization())
}

impl BrowserHttpAuthState {
    pub fn reset_page(&mut self, browser_page_id: &str) {
        self.credentials.remove(browser_page_id);
        self.top_level_origins
            .insert(browser_page_id.to_string(), None);
    }

    pub fn clear_page(&mut self, browser_page_id: &str) {
        self.credentials.remove(browser_page_id);
        self.top_level_origins.remove(browser_page_id);
    }

    pub fn set_credentials(
        &mut self,
        browser_page_id: &str,
        current_url: Option<&Url>,
        in_flight_url: Option<&Url>,
        username: String,
        password: String,
    ) -> Option<String> {
        let origin = current_url
            .and_then(browser_http_origin)
            .or_else(|| in_flight_url.and_then(browser_http_origin));
        self.top_level_origins
            .insert(browser_page_id.to_string(), origin.clone());
        self.credentials.insert(
            browser_page_id.to_string(),
            PageHttpAuthCredentials {
                origin: origin.clone(),
                username,
                password,
                attempted_challenges: HashSet::new(),
            },
        );
        origin
    }

    pub fn record_top_level_navigation(&mut self, browser_page_id: &str, url: &Url) {
        let origin = browser_http_origin(url);
        self.top_level_origins
            .insert(browser_page_id.to_string(), origin.clone());
        let Some(credentials) = self.credentials.get_mut(browser_page_id) else {
            return;
        };
        if origin.is_some() {
            if credentials.origin.is_none() {
                credentials.origin = origin;
            }
            credentials.attempted_challenges.clear();
        }
    }

    pub fn credentials_for_challenge(
        &mut self,
        browser_page_id: &str,
        request_url: &Url,
        challenge: &str,
    ) -> Option<BrowserHttpAuthCredentials> {
        let origin = browser_http_origin(request_url)?;
        let matches_top_level_origin = self
            .top_level_origins
            .get(browser_page_id)
            .is_some_and(|current| current.as_deref() == Some(origin.as_str()));
        if !matches_top_level_origin {
            return None;
        }
        let credentials = self.credentials.get_mut(browser_page_id)?;
        if credentials.origin.as_deref() != Some(origin.as_str()) {
            return None;
        }
        let attempt_key = format!("{}\n{}", request_url.as_str(), challenge);
        if !credentials.attempted_challenges.insert(attempt_key) {
            return None;
        }
        Some(BrowserHttpAuthCredentials {
            username: credentials.username.clone(),
            password: credentials.password.clone(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::BrowserHttpAuthState;
    use tauri::Url;

    fn url(value: &str) -> Url {
        Url::parse(value).expect("valid test URL")
    }

    #[test]
    fn answers_only_the_locked_origin_once_per_challenge() {
        let mut state = BrowserHttpAuthState::default();
        state.reset_page("page-1");
        state.set_credentials(
            "page-1",
            Some(&url("https://app.example.test/dashboard")),
            None,
            "alice".to_string(),
            "secret".to_string(),
        );

        let same_origin = state
            .credentials_for_challenge(
                "page-1",
                &url("https://app.example.test/api"),
                "Basic realm=\"Restricted\"",
            )
            .expect("same-origin challenge should receive credentials");
        assert_eq!(same_origin.username, "alice");
        assert_eq!(same_origin.password, "secret");

        assert!(state
            .credentials_for_challenge(
                "page-1",
                &url("https://other.example.test/steal"),
                "Basic realm=\"Restricted\"",
            )
            .is_none());

        assert!(state
            .credentials_for_challenge(
                "page-1",
                &url("https://app.example.test/api"),
                "Basic realm=\"Restricted\"",
            )
            .is_none());

        state.record_top_level_navigation("page-1", &url("https://app.example.test/again"));
        assert!(state
            .credentials_for_challenge(
                "page-1",
                &url("https://app.example.test/api"),
                "Basic realm=\"Restricted\"",
            )
            .is_some());
    }

    #[test]
    fn blank_page_credentials_latch_to_the_first_top_level_origin() {
        let mut state = BrowserHttpAuthState::default();
        state.reset_page("page-2");
        let origin = state.set_credentials(
            "page-2",
            Some(&url("about:blank")),
            None,
            "bob".to_string(),
            "pw".to_string(),
        );
        assert_eq!(origin, None);

        state.record_top_level_navigation("page-2", &url("https://first.example.test/landing"));
        assert!(state
            .credentials_for_challenge("page-2", &url("https://first.example.test/api"), "Basic")
            .is_some());

        state.record_top_level_navigation("page-2", &url("https://second.example.test/protected"));
        assert!(state
            .credentials_for_challenge(
                "page-2",
                &url("https://second.example.test/protected"),
                "Basic",
            )
            .is_none());

        state.clear_page("page-2");
        state.record_top_level_navigation("page-2", &url("https://first.example.test/landing"));
        assert!(state
            .credentials_for_challenge("page-2", &url("https://first.example.test/api"), "Basic")
            .is_none());
    }

    #[test]
    fn another_site_cannot_trigger_credentials_for_a_locked_origin() {
        let mut state = BrowserHttpAuthState::default();
        state.reset_page("page-3");
        state.set_credentials(
            "page-3",
            Some(&url("https://locked.example.test/")),
            None,
            "carol".to_string(),
            "pw".to_string(),
        );
        state.record_top_level_navigation("page-3", &url("https://other.example.test/"));

        assert!(state
            .credentials_for_challenge(
                "page-3",
                &url("https://locked.example.test/asset.png"),
                "Basic",
            )
            .is_none());
    }

    #[test]
    fn non_http_urls_never_match_credentials() {
        let mut state = BrowserHttpAuthState::default();
        state.reset_page("page-4");
        state.set_credentials(
            "page-4",
            Some(&url("about:blank")),
            None,
            "dave".to_string(),
            "pw".to_string(),
        );
        assert!(state
            .credentials_for_challenge("page-4", &url("file:///tmp/secret"), "Basic")
            .is_none());
        assert!(state
            .credentials_for_challenge("page-4", &url("data:text/html,hi"), "Basic")
            .is_none());
    }
}
