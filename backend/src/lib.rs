//! Tree Atlas inventory service: imports the published static releases into PostgreSQL and
//! answers the same queries as the browser engine over HTTP.

pub mod api;
pub mod db;
pub mod dictionary;
pub mod grid;
pub mod import;
pub mod jsjson;
pub mod normalize;
pub mod pgconfig;
pub mod release;
pub mod startup;
pub mod suggest;
pub mod types;
