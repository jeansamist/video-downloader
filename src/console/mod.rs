mod inspire;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule
        .call(crate::services::downloads::prune)
        .name("downloads:prune")
        .hourly()
        .without_overlapping();
}
