//! Which Bible is being read, told from its words.
//!
//! A preacher reading John 3:16 says "whoever believes" or "whosoever believeth", and that names
//! the Bible as surely as "in the NIV" does. Hark knows which verse is being read, so it lines up
//! the words heard with that verse in every Bible it has. Words that come out the same in all of
//! them, and words the provider got wrong, count for none. What is left are the words only some
//! of the Bibles have, and they add up over a few clauses until one Bible stands out.

/// Words of a clause that must be the passage's for it to count as reading.
const LEAST_READ: usize = 5;
/// Words a clause needs to be weighed by itself. A slow reader is heard a few words at a time, so
/// a shorter one waits for the next.
const WHOLE_CLAUSE: usize = 8;
/// Share of the words between the first and the last that match which must match too. Someone
/// telling the verse in their own words doesn't reach it.
const READ_SHARE: f32 = 0.7;
/// Words read before Hark says anything. The first clause can come close to the wrong Bible.
const LEAST_HEARD: f32 = 25.0;
/// Share of the words read that a Bible must have for Hark to say it is that one, and the most
/// that can be words only the others have. The one being read may not be on this computer, and
/// the nearest to it isn't it.
const SURE_SHARE: f32 = 0.92;
const OTHERS_SHARE: f32 = 0.02;
/// Words the Bible must have over the one in use, and over every other.
const LEAD: f32 = 4.0;
const LEAD_ON_NEXT: f32 = 2.0;
/// The same lead over the one in use, as a share of the words read. A long reading picks up
/// stray words.
const LEAD_SHARE: f32 = 0.08;
/// What a clause still counts for once the next is read, so a change of Bible is noticed.
const FADE: f32 = 0.85;

/// The chapter being read, in one Bible: each verse's number and words.
pub struct Wording<'a> {
    pub translation_id: i64,
    pub verses: &'a [(i32, String)],
}

impl Wording<'_> {
    /// The words a clause can be from when verse `at` was being read, each with its verse. The
    /// last clause may have finished one verse and begun another.
    fn near(&self, at: i32) -> (Vec<String>, Vec<i32>) {
        self.verses
            .iter()
            .filter(|(verse, _)| (at - 1..=at + 2).contains(verse))
            .flat_map(|(verse, text)| words(text).into_iter().map(move |word| (word, *verse)))
            .unzip()
    }
}

struct Tally {
    translation_id: i64,
    /// Words read that it has.
    matched: f32,
    /// Words read that it lacks and another Bible has. A word heard wrong is in none of them, so
    /// these say it isn't the one being read, however close it comes.
    others: f32,
}

/// Adds up which Bible the words read come from.
#[derive(Default)]
pub struct BibleEar {
    tallies: Vec<Tally>,
    /// Words read, whichever Bible has them.
    read: f32,
    /// A clause too short to weigh, waiting for the next.
    short: Vec<String>,
    /// The verse being read. It moves on with the words matched, since a slow reader's few words
    /// at a time can leave `ReadingMode` behind.
    at: i32,
}

impl BibleEar {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start afresh, for another reader or once the Bible in use changes.
    pub fn forget(&mut self) {
        self.tallies.clear();
        self.read = 0.0;
        self.short.clear();
    }

    /// The reading is at this verse of its chapter now.
    pub fn go_to(&mut self, verse: i32) {
        self.at = verse;
    }

    /// Take in a clause and return the Bible it settles on, when that isn't `in_use`.
    pub fn hear(&mut self, said: &str, bibles: &[Wording<'_>], in_use: i64) -> Option<i64> {
        let said = words(said);
        let mut joined = std::mem::take(&mut self.short);
        let waited = !joined.is_empty();
        joined.extend_from_slice(&said);
        if joined.len() < WHOLE_CLAUSE {
            self.short = joined;
            return None;
        }
        // Talk just before the reading went on would spoil it, so then it counts by itself.
        let reading = self.weigh(&joined, bibles) || (waited && self.weigh(&said, bibles));
        if reading { self.settled(in_use) } else { None }
    }

    /// Add a clause to the count. Returns `false`, with nothing added, when it isn't the passage.
    fn weigh(&mut self, said: &[String], bibles: &[Wording<'_>]) -> bool {
        let mut fits = Vec::with_capacity(bibles.len());
        let mut ends = Vec::with_capacity(bibles.len());
        for bible in bibles {
            let (text, verses) = bible.near(self.at);
            let fit = fit(said, &text);
            ends.push(verses.get(fit.end).copied());
            fits.push((bible.translation_id, fit));
        }
        let Some(((_, best), end)) = fits.iter().zip(ends).max_by_key(|((_, fit), _)| fit.matched)
        else {
            return false;
        };
        #[expect(clippy::cast_precision_loss, reason = "a clause has few words")]
        let reading = best.matched >= LEAST_READ
            && best.matched as f32 >= READ_SHARE * best.span as f32;
        if reading {
            self.at = end.unwrap_or(self.at);
            self.add(best.span, said.len(), &fits);
        }
        reading
    }

    #[expect(clippy::cast_precision_loss, reason = "a clause has few words")]
    fn add(&mut self, read: usize, said: usize, fits: &[(i64, Fit)]) {
        // A Bible added or removed since starts the count again.
        let same = self.tallies.len() == fits.len()
            && self.tallies.iter().zip(fits).all(|(tally, (id, _))| tally.translation_id == *id);
        if !same {
            self.read = 0.0;
            self.tallies = fits
                .iter()
                .map(|&(translation_id, _)| Tally { translation_id, matched: 0.0, others: 0.0 })
                .collect();
        }
        self.read = self.read * FADE + read as f32;
        for (tally, (_, fit)) in self.tallies.iter_mut().zip(fits) {
            let others = (0..said)
                .filter(|&at| !fit.has[at] && fits.iter().any(|(_, other)| other.has[at]))
                .count();
            tally.matched = tally.matched * FADE + fit.matched as f32;
            tally.others = tally.others * FADE + others as f32;
        }
    }

    fn settled(&self, in_use: i64) -> Option<i64> {
        let used = self.tallies.iter().find(|tally| tally.translation_id == in_use)?.matched;
        let best = self.tallies.iter().max_by(|a, b| a.matched.total_cmp(&b.matched))?;
        let next = self
            .tallies
            .iter()
            .filter(|tally| tally.translation_id != best.translation_id)
            .map(|tally| tally.matched)
            .fold(0.0, f32::max);
        let lead = best.matched - used;
        (self.read >= LEAST_HEARD
            && best.matched >= SURE_SHARE * self.read
            && best.others <= OTHERS_SHARE * self.read
            && lead >= LEAD
            && lead >= LEAD_SHARE * self.read
            && best.matched - next >= LEAD_ON_NEXT)
            .then_some(best.translation_id)
    }
}

/// How a clause lines up with a text.
struct Fit {
    /// Which words of the clause the text has, in the same order.
    has: Vec<bool>,
    /// How many that is.
    matched: usize,
    /// Words of the clause from the first that matched to the last.
    span: usize,
    /// Where in the text the last match is.
    end: usize,
}

/// The longest run of `said` that `text` has in the same order, with gaps.
fn fit(said: &[String], text: &[String]) -> Fit {
    let width = text.len() + 1;
    // Longest match of the words from here on, for every start in both.
    let mut long = vec![0_u16; (said.len() + 1) * width];
    for i in (0..said.len()).rev() {
        for j in (0..text.len()).rev() {
            long[i * width + j] = if said[i] == text[j] {
                long[(i + 1) * width + j + 1] + 1
            } else {
                long[(i + 1) * width + j].max(long[i * width + j + 1])
            };
        }
    }
    let matched = usize::from(long[0]);
    let mut has = vec![false; said.len()];
    let (mut first, mut last, mut end) = (None, 0, 0);
    let (mut i, mut j) = (0, 0);
    while i < said.len() && j < text.len() {
        if said[i] == text[j] {
            first.get_or_insert(i);
            last = i;
            end = j;
            has[i] = true;
            i += 1;
            j += 1;
        } else if long[(i + 1) * width + j] >= long[i * width + j + 1] {
            i += 1;
        } else {
            j += 1;
        }
    }
    Fit { has, matched, span: first.map_or(0, |first| last + 1 - first), end }
}

/// Two words in an old Bible that are one today, and one when heard.
const PAIRS: [(&str, &[&str]); 5] = [
    ("any", &["thing", "one", "more"]),
    ("every", &["thing", "one"]),
    ("some", &["thing", "one"]),
    ("for", &["ever", "evermore"]),
    ("to", &["day", "morrow", "night"]),
];

/// The words of `text` as they sound: no case, no punctuation, British and American alike, and
/// "any thing" the same as "anything".
fn words(text: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    for word in single_words(text) {
        let joins = |last: &&mut String| {
            PAIRS.iter().any(|(first, rest)| *first == last.as_str() && rest.contains(&word.as_str()))
        };
        match words.last_mut().filter(joins) {
            Some(last) => last.push_str(&word),
            None => words.push(word),
        }
    }
    words
}

fn single_words(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|ch: char| !ch.is_alphanumeric() && ch != '\'' && ch != '’')
        .map(|word| {
            let word: String =
                word.chars().filter(|ch| ch.is_alphanumeric()).flat_map(char::to_lowercase).collect();
            match word.strip_suffix("our") {
                Some(start) if start.len() > 2 => format!("{start}or"),
                _ => word,
            }
        })
        .filter(|word| !word.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A line for each verse, numbered from 1, so a reading goes past the verses it starts near.
    const KJV: &str = "For God sent not his Son into the world to condemn the world;
        but that the world through him might be saved.
        He that believeth on him is not condemned:
        but he that believeth not is condemned already,
        because he hath not believed in the name of the only begotten Son of God.";
    const WEB: &str = "For God didn\u{2019}t send his Son into the world to judge the world,
        but that the world should be saved through him.
        He who believes in him is not judged.
        He who doesn\u{2019}t believe has been judged already,
        because he has not believed in the name of the one and only Son of God.";

    fn verses(chapter: &str) -> Vec<(i32, String)> {
        (1..).zip(chapter.lines().map(String::from)).collect()
    }

    /// An ear for a reading that starts at the first verse.
    fn new_ear() -> BibleEar {
        let mut ear = BibleEar::new();
        ear.go_to(1);
        ear
    }

    /// What each clause settles on.
    fn hear(ear: &mut BibleEar, clauses: &[&str], in_use: i64) -> Vec<Option<i64>> {
        let (kjv, web) = (verses(KJV), verses(WEB));
        let bibles = [
            Wording { translation_id: 1, verses: &kjv },
            Wording { translation_id: 2, verses: &web },
        ];
        clauses.iter().map(|said| ear.hear(said, &bibles, in_use)).collect()
    }

    const READ_WEB: [&str; 3] = [
        "for god didn't send his son into the world to judge the world",
        "but that the world should be saved through him he who believes in him is not judged",
        "he who doesn't believe has been judged already because he has not believed in the name",
    ];

    #[test]
    fn the_words_only_one_bible_has_say_which_is_read() {
        let settled = hear(&mut new_ear(), &READ_WEB, 1);
        assert_eq!(settled, [None, Some(2), Some(2)], "the first clause is too few words");
        assert_eq!(hear(&mut new_ear(), &READ_WEB, 2), [None; 3], "it is in use already");
    }

    #[test]
    fn a_slow_reading_heard_a_few_words_at_a_time_settles_as_soon() {
        let mut ear = new_ear();
        let few: Vec<String> = READ_WEB
            .iter()
            .flat_map(|said| words(said).chunks(4).map(|few| few.join(" ")).collect::<Vec<_>>())
            .collect();
        let few: Vec<&str> = few.iter().map(String::as_str).collect();
        let settled = hear(&mut ear, &few, 1).iter().position(|settled| *settled == Some(2));
        assert!(settled.is_some_and(|at| at < 10), "{settled:?}");
    }

    #[test]
    fn a_short_aside_does_not_spoil_the_reading_after_it() {
        let mut ear = new_ear();
        hear(&mut ear, &READ_WEB[..1], 1);
        assert_eq!(hear(&mut ear, &["hallelujah somebody", READ_WEB[1]], 1), [None, Some(2)]);
    }

    #[test]
    fn two_words_in_an_old_bible_are_one_as_they_are_heard() {
        assert_eq!(words("not any thing made, for ever, to day"), words("not anything made forever today"));
        assert_eq!(words("for God gave to every man"), ["for", "god", "gave", "to", "every", "man"]);
    }

    #[test]
    fn talk_a_loose_telling_and_words_both_have_settle_nothing() {
        for said in [
            "my father used to tell me about the day he bought his first car in the city",
            "so god he did not send his own son down here just to judge all of us people in this world",
            "that the world his son into the world the world because he not believed in the name of the son of god",
        ] {
            assert_eq!(hear(&mut new_ear(), &[said; 4], 1), [None; 4], "{said}");
        }
    }

    #[test]
    fn a_bible_that_is_not_here_is_not_taken_for_its_nearest() {
        // The KJV's words, some of them brought up to date as neither Bible has them.
        let mut ear = new_ear();
        let clauses = [
            "for god did not send his son into the world to condemn the world",
            "but that the world through him might be saved he who believes in him is not condemned",
            "but he who does not believe is condemned already because he has not believed in the name",
        ];
        assert_eq!(hear(&mut ear, &clauses, 1), [None; 3]);
        ear.forget();
        assert_eq!(hear(&mut ear, &clauses, 2), [None; 3]);
    }

    #[test]
    fn it_starts_afresh_when_told_to_or_when_the_bibles_change() {
        let mut ear = new_ear();
        hear(&mut ear, &READ_WEB[..1], 1);
        ear.forget();
        assert_eq!(hear(&mut ear, &READ_WEB[1..2], 1), [None]);
        let web = verses(WEB);
        let only_web = [Wording { translation_id: 2, verses: &web }];
        assert_eq!(ear.hear(READ_WEB[2], &only_web, 1), None);
        assert_eq!(hear(&mut ear, &READ_WEB[2..], 1), [None]);
    }
}
