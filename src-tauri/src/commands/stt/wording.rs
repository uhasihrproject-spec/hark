//! Which Bible the preacher is reading from, told from the words.

use std::sync::{Arc, Mutex};

use hark_bible::{BibleDb, BibleError};
use hark_detection::wording::{BibleEar, Wording};
use hark_detection::ReadingMode;
use tauri::{AppHandle, Manager, Runtime, State};

use super::reading::{read_chapter, reading_if_live, Chapter};
use super::session::{bible_read_failed, emit_if_live, Live};
use super::translation::change_to_the_one_read;
use crate::state::{lock_or_recover, AppState};

/// The chapter being read, in the Bible in use and every other of its language.
struct Open {
    /// Its book and chapter.
    place: (i32, i32),
    in_use: i64,
    bibles: Vec<(i64, Chapter)>,
}

/// Follows which Bible is being read through a session.
#[derive(Default)]
pub(super) struct Reader {
    ear: BibleEar,
    open: Option<Open>,
    /// The book, chapter and verse reading mode was at last.
    place: Option<(i32, i32, i32)>,
    in_use: Option<i64>,
    /// The Bible Hark changed to.
    chosen: Option<i64>,
    /// Someone changed the Bible after Hark did, so Hark leaves it alone.
    overruled: bool,
}

impl Reader {
    /// Take in words just heard. Once they settle on another Bible, change to it, go on
    /// reading in it, and offer the verse being read again.
    pub(super) fn hear<R: Runtime>(&mut self, app: &AppHandle<R>, live: &Live, said: &str) {
        let (in_use, on, db) = {
            let state: State<'_, Mutex<AppState>> = app.state();
            let state = lock_or_recover(&state);
            (state.active_translation_id, state.match_bible, state.bible_db.clone())
        };
        if self.in_use.replace(in_use) != Some(in_use) {
            self.ear.forget();
            self.overruled |= self.chosen.is_some_and(|chosen| chosen != in_use);
        }
        if !on || self.overruled {
            return;
        }
        let rm = app.state::<Mutex<ReadingMode>>();
        let (place, verse) = {
            let rm = lock_or_recover(&rm);
            let Some(verse) = rm.current_verse().filter(|_| !rm.is_lost()) else { return };
            ((rm.current_book(), rm.current_chapter()), verse)
        };
        // Between its moves the ear keeps the place itself.
        let at = (place.0, place.1, verse);
        if self.place.replace(at) != Some(at) {
            self.ear.go_to(verse);
        }
        if !self.open.as_ref().is_some_and(|open| open.place == place && open.in_use == in_use) {
            let Some(db) = db else { return };
            match open_chapter(&db, place, in_use) {
                Ok(bibles) => self.open = Some(Open { place, in_use, bibles }),
                Err(e) => return bible_read_failed(app, live, "Reading a chapter", &e),
            }
        }
        let Some(open) = self.open.as_mut().filter(|open| open.bibles.len() > 1) else {
            return;
        };

        let bibles: Vec<_> = open
            .bibles
            .iter()
            .map(|(id, verses)| Wording { translation_id: *id, verses })
            .collect();
        let Some(read) = self.ear.hear(said, &bibles, in_use) else { return };
        if !change_to_the_one_read(app, live, in_use, read) {
            return;
        }
        self.chosen = Some(read);
        self.in_use = Some(read);
        open.in_use = read;
        let verses = open.bibles.iter().find(|(id, _)| *id == read).map(|(_, verses)| verses.clone());

        let Some(mut rm) = reading_if_live(&rm, live) else { return };
        let went_on = verses.is_some_and(|verses| rm.reword(read, verses));
        let verse = if went_on { rm.again() } else { None };
        drop(rm);
        if let Some(verse) = verse {
            emit_if_live(app, live, "reading_mode_verse", &verse);
        }
    }
}

/// The chapter in every Bible of the language in use, that one included.
fn open_chapter(
    db: &Arc<BibleDb>,
    (book, chapter): (i32, i32),
    in_use: i64,
) -> Result<Vec<(i64, Chapter)>, BibleError> {
    let all = db.list_translations()?;
    let language = all.iter().find(|bible| bible.id == in_use).map(|bible| &bible.language);
    all.iter()
        .filter(|bible| Some(&bible.language) == language)
        .map(|bible| {
            let verses = db.get_chapter(bible.id, book, chapter)?;
            Ok((bible.id, verses.into_iter().map(|v| (v.verse, v.text)).collect()))
        })
        .collect()
}

/// Go on with a reading in the Bible in use, when that changed since its chapter was opened.
/// Nothing is shown: the next verse comes in that Bible.
pub(super) fn follow_bible<R: Runtime>(app: &AppHandle<R>, live: &Live) {
    let state: State<'_, Mutex<AppState>> = app.state();
    let rm = app.state::<Mutex<ReadingMode>>();
    let (book, chapter) = {
        let in_use = lock_or_recover(&state).active_translation_id;
        let rm = lock_or_recover(&rm);
        if !rm.is_active() || rm.translation_id() == in_use {
            return;
        }
        (rm.current_book(), rm.current_chapter())
    };
    match read_chapter(&state, book, chapter) {
        (in_use, Ok(verses)) => {
            if let Some(mut rm) = reading_if_live(&rm, live) {
                rm.reword(in_use, verses);
            }
        }
        (_, Err(e)) => bible_read_failed(app, live, "Reading a chapter", &e),
    }
}
