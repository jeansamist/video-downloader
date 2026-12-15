use laravel::prelude::*;

const KEY: &str = "downloads.owner";

/// An anonymous, per-browser token that scopes downloads to the visitor who started them.
pub fn token(session: &Session) -> String {
    if let Some(token) = session.get::<String>(KEY) {
        return token;
    }

    let token = laravel::str::uuid().to_string();
    session.put(KEY, &token);

    token
}
