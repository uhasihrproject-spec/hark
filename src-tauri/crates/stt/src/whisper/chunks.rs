use std::time::Duration;

use hark_audio::{AudioFrame, FRAME_MS, FRAME_SAMPLES, SAMPLE_RATE};

/// A forced cut looks for a pause from here to `MAX_FRAMES`. On the JFK clip a 4 s floor had
/// no pause to use and split "ask not", where a 3 s floor finds one. The longest chunk, and so
/// the wait for its words, stays 5.2 s.
const MIN_CUT_FRAMES: usize = (3_000 / FRAME_MS) as usize;
const MAX_FRAMES: usize = (5_200 / FRAME_MS) as usize;
/// With the worker free, a pause this long ends a chunk early, so a reference said before a breath
/// doesn't wait for 5.2 s to fill. It is longer than the gaps inside words and shorter than the
/// 750 ms that ends the speech.
const PAUSE_FRAMES: usize = (240 / FRAME_MS) as usize;
/// The shortest chunk a pause may end. Whisper mishears a word or two on their own.
const MIN_EARLY_FRAMES: usize = (1_500 / FRAME_MS) as usize;
const MIN_DECODE_SAMPLES: usize = SAMPLE_RATE as usize / 10;
pub(super) const VOICE_RMS: f32 = crate::WHISPER_VOICE_RMS;

pub(super) struct Chunks {
    samples: Vec<f32>,
    energy: Vec<f32>,
    start_ms: u64,
}

impl Chunks {
    pub(super) fn new() -> Self {
        Self {
            samples: Vec::with_capacity(MAX_FRAMES * FRAME_SAMPLES),
            energy: Vec::with_capacity(MAX_FRAMES),
            start_ms: 0,
        }
    }

    pub(super) fn push(&mut self, frame: &AudioFrame, rms: f32) {
        if self.energy.is_empty() {
            self.start_ms = frame.timestamp_ms;
        }
        self.energy.push(rms);
        self.samples.extend_from_slice(&frame.samples);
    }

    /// Samples of the frames held for the next chunk that are speech, not silence.
    pub(super) fn voiced_samples(&self) -> usize {
        self.energy.iter().filter(|&&rms| rms >= VOICE_RMS).count() * FRAME_SAMPLES
    }

    /// Whether the speaker has paused with enough said to be worth reading now. `spare` is how
    /// much must be gathered for the worker to keep up, or None while it is busy.
    pub(super) fn paused(&self, spare: Option<Duration>) -> bool {
        let Some(spare) = spare else { return false };
        let gathered = self.energy.len();
        gathered >= MIN_EARLY_FRAMES
            && gathered as u128 * u128::from(FRAME_MS) >= spare.as_millis()
            && self.energy[gathered - PAUSE_FRAMES..].iter().all(|&rms| rms < VOICE_RMS)
            && self.energy.iter().any(|&rms| rms >= VOICE_RMS)
    }

    /// The lower bound prevents taking a tiny cut every time one word is quiet.
    /// On ties, take the latest quiet frame so fewer words wait for the next decode.
    /// Returns whether the cut held speech and went to `decode`.
    pub(super) fn cut(&mut self, end: bool, decode: impl FnOnce(&[f32], u64)) -> bool {
        let frames = if end {
            self.energy.len()
        } else if self.energy.len() >= MAX_FRAMES {
            let mut quietest = MIN_CUT_FRAMES - 1;
            for index in MIN_CUT_FRAMES..MAX_FRAMES {
                if self.energy[index] <= self.energy[quietest] {
                    quietest = index;
                }
            }
            quietest + 1
        } else {
            return false;
        };

        let cut_at = frames * FRAME_SAMPLES;
        let voiced = self.energy[..frames].iter().any(|&rms| rms >= VOICE_RMS);
        if voiced {
            if cut_at < MIN_DECODE_SAMPLES {
                self.samples.resize(MIN_DECODE_SAMPLES, 0.0);
            }
            decode(
                &self.samples[..cut_at.max(MIN_DECODE_SAMPLES)],
                self.start_ms,
            );
        }
        if end {
            self.samples.clear();
            self.energy.clear();
        } else {
            self.samples.drain(..cut_at);
            self.energy.drain(..frames);
            self.start_ms += frames as u64 * FRAME_MS;
        }
        voiced
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(timestamp_ms: u64, sample: f32) -> AudioFrame {
        AudioFrame {
            timestamp_ms,
            samples: [sample; FRAME_SAMPLES],
        }
    }

    #[test]
    fn cuts_at_a_recent_quiet_point_and_keeps_the_tail_exactly_once() {
        let mut chunks = Chunks::new();
        for ms in (0..5_200).step_by(20) {
            let rms = match ms {
                1_000 => 0.0,
                4_480 => 0.001,
                _ => 0.1,
            };
            chunks.push(&frame(ms, rms), rms);
            chunks.cut(false, |samples, start_ms| {
                assert_eq!(ms, 5_180);
                assert_eq!(start_ms, 0);
                assert_eq!(samples.len(), 72_000);
                assert!(samples[71_680..]
                    .iter()
                    .all(|sample| sample.to_bits() == 0.001_f32.to_bits()));
            });
        }
        let mut read_tail = false;
        chunks.cut(true, |samples, start_ms| {
            read_tail = true;
            assert_eq!(start_ms, 4_500);
            assert_eq!(samples.len(), 11_200);
        });
        assert!(read_tail);
        chunks.cut(true, |_, _| panic!("tail was already decoded"));
    }

    #[test]
    fn a_pause_early_in_the_window_is_used_instead_of_a_word_late_in_it() {
        let mut chunks = Chunks::new();
        let mut cut_at = None;
        for ms in (0..5_200).step_by(20) {
            let rms = if ms == 3_100 { 0.001 } else { 0.1 };
            chunks.push(&frame(ms, rms), rms);
            chunks.cut(false, |samples, _| cut_at = Some(samples.len()));
        }
        assert_eq!(cut_at, Some(3_120 * 16));
    }

    #[test]
    fn of_two_pauses_alike_the_later_one_is_used() {
        let mut chunks = Chunks::new();
        let mut cut_at = None;
        for ms in (0..5_200).step_by(20) {
            let rms = if ms == 3_100 || ms == 4_000 { 0.001 } else { 0.1 };
            chunks.push(&frame(ms, rms), rms);
            chunks.cut(false, |samples, _| cut_at = Some(samples.len()));
        }
        assert_eq!(cut_at, Some(4_020 * 16));
    }

    #[test]
    fn a_long_silence_is_let_go_without_whisper_and_the_next_words_keep_their_time() {
        let mut chunks = Chunks::new();
        for ms in (0..5_200).step_by(20) {
            chunks.push(&frame(ms, 0.0), 0.0);
            assert!(!chunks.cut(false, |_, _| panic!("silence reached Whisper")));
        }
        chunks.push(&frame(5_200, 0.1), 0.1);
        chunks.push(&frame(5_220, 0.0), 0.0);
        assert_eq!(chunks.voiced_samples(), FRAME_SAMPLES);
        let mut started = None;
        assert!(chunks.cut(true, |_, start_ms| started = Some(start_ms)));
        assert_eq!(started, Some(5_200));
        assert_eq!(chunks.voiced_samples(), 0);
    }

    #[test]
    fn a_pause_is_taken_early_only_with_enough_said_and_the_worker_free() {
        let after = |speech: u64, quiet: u64, spare: Option<u64>| {
            let mut chunks = Chunks::new();
            for ms in (0..speech + quiet).step_by(20) {
                let rms = if ms < speech { 0.1 } else { 0.0 };
                chunks.push(&frame(ms, rms), rms);
            }
            chunks.paused(spare.map(Duration::from_millis))
        };
        assert!(after(1_300, 240, Some(400)));
        assert!(!after(1_300, 220, Some(400)), "a gap between two words");
        assert!(!after(1_000, 240, Some(400)), "too little for Whisper to go on");
        assert!(!after(1_300, 240, None), "the worker is busy");
        assert!(!after(2_000, 240, Some(3_000)), "a computer this slow would fall behind");
        assert!(!after(0, 2_000, Some(400)), "nobody spoke");
    }

    #[test]
    fn pads_short_speech_but_does_not_decode_silence() {
        let mut chunks = Chunks::new();
        chunks.push(&frame(2_000, 0.0), 0.0);
        chunks.cut(true, |_, _| panic!("silence reached Whisper"));
        chunks.push(&frame(3_000, 0.1), 0.1);
        let mut read = false;
        chunks.cut(true, |samples, start_ms| {
            read = true;
            assert_eq!(start_ms, 3_000);
            assert_eq!(samples[..320], [0.1; 320]);
            assert_eq!(samples[320..], [0.0; 1_280]);
        });
        assert!(read);
    }
}
