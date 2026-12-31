use super::*;
use crossbeam_channel::{bounded, Receiver};

/// What the phone page does to its sound, so the two can be held against each other.
struct Encoder {
    sample: i32,
    index: usize,
    number: u32,
}

impl Encoder {
    fn new(number: u32) -> Self {
        Self {
            sample: 0,
            index: 0,
            number,
        }
    }

    fn packet(&mut self, pcm: &[i16]) -> Vec<u8> {
        assert_eq!(pcm.len(), 1_600);
        let sample = i16::try_from(self.sample).unwrap().to_be_bytes();
        let mut out = vec![VERSION, u8::try_from(self.index).unwrap(), sample[0], sample[1]];
        out.extend_from_slice(&self.number.to_be_bytes());
        self.number += 1;
        for pair in pcm.as_chunks::<2>().0 {
            let low = self.code(pair[0]);
            out.push(low | self.code(pair[1]) << 4);
        }
        out
    }

    fn code(&mut self, sample: i16) -> u8 {
        let step = STEPS[self.index];
        let mut away = i32::from(sample) - self.sample;
        let mut code = if away < 0 { 8 } else { 0 };
        away = away.abs();
        for (bit, part) in [(4, step), (2, step >> 1), (1, step >> 2)] {
            if away >= part {
                code |= bit;
                away -= part;
            }
        }
        let mut decoder = Adpcm {
            sample: self.sample,
            index: self.index,
        };
        decoder.next(code);
        (self.sample, self.index) = (decoder.sample, decoder.index);
        code
    }
}

#[expect(
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation,
    reason = "a test tone well inside 16 bits"
)]
fn tone(packet: usize) -> Vec<i16> {
    (0..1_600)
        .map(|i| {
            let at = (packet * 1_600 + i) as f32 / 16_000.0;
            ((std::f32::consts::TAU * 440.0 * at).sin() * 8_000.0) as i16
        })
        .collect()
}

fn phone() -> &'static PhoneMic {
    Box::leak(Box::new(PhoneMic::new()))
}

struct Listener {
    open: Option<PhoneOpen>,
    frames: Receiver<AudioFrame>,
    lost: Arc<AtomicBool>,
}

fn listen(mic: &'static PhoneMic, gain: f32) -> Listener {
    let (sender, frames) = bounded(PHONE_QUEUE);
    let lost = Arc::new(AtomicBool::new(false));
    let open = Some(mic.open(Gain::new(gain), sender, lost.clone()).unwrap());
    Listener { open, frames, lost }
}

#[test]
fn a_tone_comes_back_as_it_was_said() {
    let mic = phone();
    mic.set_ready(true);
    let listener = listen(mic, 1.0);
    let mut encoder = Encoder::new(0);
    for packet in 0..10 {
        let bytes = encoder.packet(&tone(packet));
        assert_eq!(bytes.len(), PACKET);
        mic.packet(&bytes);
    }
    let frames: Vec<_> = listener.frames.try_iter().collect();
    assert_eq!(frames.len(), 50);
    let times: Vec<_> = frames.iter().map(|f| f.timestamp_ms).collect();
    assert_eq!(times, (0..50).map(|n| n * 20).collect::<Vec<_>>());

    let heard: Vec<f32> = frames.iter().flat_map(|f| f.samples).collect();
    let said: Vec<f32> = (0..10)
        .flat_map(tone)
        .map(|s| f32::from(s) / 32_768.0)
        .collect();
    let power = |of: &mut dyn Iterator<Item = f32>| of.map(|s| s * s).sum::<f32>();
    // The first 20 ms are the decoder finding the level.
    let noise = power(&mut heard.iter().zip(&said).skip(320).map(|(h, s)| h - s));
    let signal = power(&mut said.iter().skip(320).copied());
    let db = 10.0 * (signal / noise).log10();
    assert!(db > 25.0, "signal to noise {db} dB");
}

#[test]
fn the_boost_is_applied_and_never_goes_past_full() {
    let mic = phone();
    mic.set_ready(true);
    let quiet = listen(mic, 0.5);
    mic.packet(&Encoder::new(0).packet(&tone(0)));
    let half = quiet.frames.try_iter().last().unwrap();
    let loud = listen(mic, 2.0);
    mic.packet(&Encoder::new(0).packet(&[i16::MAX; 1_600]));
    let peak = |f: &AudioFrame| f.samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
    assert!((peak(&half) - 0.122).abs() < 0.02, "{}", peak(&half));
    let full = loud.frames.try_iter().last().unwrap();
    assert!((peak(&full) - 1.0).abs() < f32::EPSILON);
}

#[test]
fn packets_the_phone_dropped_leave_a_gap_and_a_new_count_does_not() {
    let mut clock = Clock::default();
    assert_eq!(clock.place(40), 0, "the first follows on, whatever its number");
    assert_eq!(clock.place(41), 100);
    assert_eq!(clock.place(44), 400, "two packets were lost");
    assert_eq!(clock.place(0), 500, "another phone, or the same one again");
    assert_eq!(clock.place(5_000), 600, "too far ahead to be lost sound");
    assert_eq!(clock.place(5_000), 700, "a number said twice is not a gap");
}

#[test]
fn a_broken_packet_is_dropped() {
    let mic = phone();
    mic.set_ready(true);
    let listener = listen(mic, 1.0);
    let good = Encoder::new(0).packet(&tone(0));
    let mut wrong_version = good.clone();
    wrong_version[0] = 2;
    let mut wrong_index = good.clone();
    wrong_index[1] = 89;
    for bytes in [&[][..], &good[..100], &wrong_version, &wrong_index] {
        mic.packet(bytes);
    }
    assert!(listener.frames.is_empty());
    mic.packet(&good);
    assert_eq!(listener.frames.len(), 5);
}

#[test]
fn it_opens_only_while_a_phone_is_there_and_is_lost_when_it_goes() {
    let mic = phone();
    let (sender, _frames) = bounded(1);
    let none = mic.open(Gain::default(), sender, Arc::default());
    assert!(matches!(none, Err(AudioError::DeviceNotFound(id)) if id == PHONE_ID));
    mic.set_ready(true);
    let listener = listen(mic, 1.0);
    assert!(!listener.lost.load(Ordering::SeqCst));
    mic.set_ready(false);
    assert!(listener.lost.load(Ordering::SeqCst));
}

#[test]
fn the_phone_is_told_when_it_is_wanted_and_a_late_close_changes_nothing() {
    let mic = phone();
    let told = Arc::new(Mutex::new(Vec::new()));
    let hear = told.clone();
    mic.on_wanted(move |on| hear.lock().unwrap().push(on));
    mic.set_ready(true);
    let mut check = listen(mic, 1.0);
    let mut sermon = listen(mic, 1.0);
    // The check the sermon took it from closes late.
    drop(check.open.take());
    mic.packet(&Encoder::new(0).packet(&tone(0)));
    assert_eq!(sermon.frames.len(), 5);
    assert!(check.frames.is_empty());
    drop(sermon.open.take());
    assert_eq!(*told.lock().unwrap(), [true, true, false]);
    mic.packet(&Encoder::new(1).packet(&tone(1)));
    assert_eq!(sermon.frames.len(), 5, "nothing arrives once it is closed");
}
