//! A phone as the microphone. Its sound comes over the network in packets, not from a
//! device, and turns into the same 20 ms frames a device gives.
//!
//! A packet holds 100 ms: 1,600 samples at 16 kHz, 4 bits each (IMA ADPCM), so a 90 minute
//! sermon costs the phone about 45 MB. Every packet starts its decoder afresh, so a lost one
//! spoils nothing after it.
//!
//! | bytes | what |
//! |---|---|
//! | 0 | the version, 1 |
//! | 1 | the decoder's step index, 0 to 88 |
//! | 2, 3 | the decoder's last sample, signed, big-endian |
//! | 4 to 7 | the packet's number, big-endian. It counts packets the phone dropped too |
//! | 8 to 807 | the samples, the low half of each byte first |

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use crossbeam_channel::Sender;

use crate::types::{AudioFrame, Gain, FRAME_MS, FRAME_SAMPLES};
use crate::AudioError;

/// The microphone id that means the phone. No real device has this name.
pub const PHONE_ID: &str = "hark:phone";

/// Frames that may wait to be read. A phone that lost its signal for a moment sends what it
/// kept all at once, up to 4 s, where a device never gives more than a few frames.
pub const PHONE_QUEUE: usize = 256;

const VERSION: u8 = 1;
const HEADER: usize = 8;
const FRAMES: usize = 5;
const PACKET: usize = HEADER + FRAMES * FRAME_SAMPLES / 2;
const PACKET_MS: u64 = FRAMES as u64 * FRAME_MS;
/// A packet number this far ahead is a phone that started over, not a minute of lost sound.
const NEW_COUNT: u32 = 600;

/// The phone Hark listens to. There is one, as there is one microphone.
pub static PHONE: PhoneMic = PhoneMic::new();

/// Whether this microphone id is the phone.
pub fn is_phone(device_id: Option<&str>) -> bool {
    device_id == Some(PHONE_ID)
}

type Wanted = Box<dyn Fn(bool) + Send + Sync>;

/// The way from the phone's packets to whoever has the microphone open.
pub struct PhoneMic {
    now: Mutex<Now>,
    wanted: OnceLock<Wanted>,
}

struct Now {
    ready: bool,
    opened: u64,
    open: Option<Open>,
}

struct Open {
    id: u64,
    gain: Gain,
    sender: Sender<AudioFrame>,
    lost: Arc<AtomicBool>,
    clock: Clock,
}

impl PhoneMic {
    const fn new() -> Self {
        let now = Now {
            ready: false,
            opened: 0,
            open: None,
        };
        Self {
            now: Mutex::new(now),
            wanted: OnceLock::new(),
        }
    }

    fn now(&self) -> MutexGuard<'_, Now> {
        self.now.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `tell` hears whether Hark wants the phone's sound, so the phone sends it only then.
    /// Only the first call counts.
    pub fn on_wanted(&self, tell: impl Fn(bool) + Send + Sync + 'static) {
        let _ = self.wanted.set(Box::new(tell));
    }

    fn say_wanted(&self, on: bool) {
        if let Some(tell) = self.wanted.get() {
            tell(on);
        }
    }

    /// A phone is there to be the microphone, or has gone. Whoever has it open loses it.
    pub fn set_ready(&self, ready: bool) {
        let mut now = self.now();
        now.ready = ready;
        if !ready {
            if let Some(open) = &now.open {
                open.lost.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn is_ready(&self) -> bool {
        self.now().ready
    }

    /// Sound from the phone. A packet that isn't whole, or that nobody has the microphone
    /// open for, is dropped.
    pub fn packet(&self, bytes: &[u8]) {
        let mut now = self.now();
        let Some(open) = &mut now.open else { return };
        let Some(packet) = Packet::read(bytes) else {
            return;
        };
        let start = open.clock.place(packet.number);
        let gain = open.gain.get();
        packet.frames(|index, mut samples| {
            for sample in &mut samples {
                *sample = (*sample * gain).clamp(-1.0, 1.0);
            }
            let timestamp_ms = start + index * FRAME_MS;
            let _ = open.sender.try_send(AudioFrame {
                samples,
                timestamp_ms,
            });
        });
    }

    /// Listen to the phone until what this returns is dropped. Opening it again takes it
    /// from whoever had it.
    ///
    /// # Errors
    ///
    /// No phone is there.
    pub(crate) fn open(
        &'static self,
        gain: Gain,
        sender: Sender<AudioFrame>,
        lost: Arc<AtomicBool>,
    ) -> Result<PhoneOpen, AudioError> {
        let mut now = self.now();
        if !now.ready {
            return Err(AudioError::DeviceNotFound(PHONE_ID.into()));
        }
        now.opened += 1;
        let id = now.opened;
        now.open = Some(Open {
            id,
            gain,
            sender,
            lost,
            clock: Clock::default(),
        });
        // Said under the lock, so an open and a close can't be told in the wrong order.
        self.say_wanted(true);
        Ok(PhoneOpen { mic: self, id })
    }
}

/// The phone, open as the microphone.
pub(crate) struct PhoneOpen {
    mic: &'static PhoneMic,
    id: u64,
}

impl Drop for PhoneOpen {
    fn drop(&mut self) {
        let mut now = self.mic.now();
        if now.open.as_ref().is_some_and(|open| open.id == self.id) {
            now.open = None;
            self.mic.say_wanted(false);
        }
    }
}

/// Turns packet numbers into audio time since the microphone opened. Numbers the phone
/// skipped leave a gap, which is how lost speech is counted.
#[derive(Default)]
struct Clock {
    last: Option<u32>,
    next_ms: u64,
}

impl Clock {
    /// When this packet starts.
    fn place(&mut self, number: u32) -> u64 {
        // The first packet, one from a phone that started counting again, and one after a
        // whole minute away all follow straight on.
        let skipped = self
            .last
            .and_then(|last| number.checked_sub(last))
            .and_then(|ahead| ahead.checked_sub(1))
            .filter(|&skipped| skipped < NEW_COUNT)
            .unwrap_or(0);
        let at = self.next_ms + u64::from(skipped) * PACKET_MS;
        self.last = Some(number);
        self.next_ms = at + PACKET_MS;
        at
    }
}

struct Packet<'a> {
    number: u32,
    decoder: Adpcm,
    data: &'a [u8],
}

impl<'a> Packet<'a> {
    fn read(bytes: &'a [u8]) -> Option<Self> {
        if bytes.len() != PACKET {
            return None;
        }
        let (&[version, index, high, low, a, b, c, d], data) = bytes.split_first_chunk::<HEADER>()?;
        let index = usize::from(index);
        if version != VERSION || index >= STEPS.len() {
            return None;
        }
        Some(Self {
            number: u32::from_be_bytes([a, b, c, d]),
            decoder: Adpcm {
                sample: i32::from(i16::from_be_bytes([high, low])),
                index,
            },
            data,
        })
    }

    /// The packet's five frames, in order.
    fn frames(mut self, mut each: impl FnMut(u64, [f32; FRAME_SAMPLES])) {
        for (index, half) in (0..).zip(self.data.as_chunks::<{ FRAME_SAMPLES / 2 }>().0) {
            let mut samples = [0.0; FRAME_SAMPLES];
            for (pair, byte) in samples.as_chunks_mut::<2>().0.iter_mut().zip(half) {
                pair[0] = self.decoder.next(byte & 0x0f);
                pair[1] = self.decoder.next(byte >> 4);
            }
            each(index, samples);
        }
    }
}

/// The IMA ADPCM decoder: each 4 bits say how far the next sample moves, in steps that grow
/// when the sound is loud and shrink when it is quiet.
struct Adpcm {
    sample: i32,
    index: usize,
}

impl Adpcm {
    #[expect(
        clippy::cast_precision_loss,
        reason = "a sample is clamped to 16 bits, which an f32 holds exactly"
    )]
    fn next(&mut self, code: u8) -> f32 {
        let step = STEPS[self.index];
        let mut moved = step >> 3;
        for (bit, part) in [(4, step), (2, step >> 1), (1, step >> 2)] {
            if code & bit != 0 {
                moved += part;
            }
        }
        if code & 8 != 0 {
            moved = -moved;
        }
        self.sample = (self.sample + moved).clamp(i32::from(i16::MIN), i32::from(i16::MAX));
        self.index = match code & 7 {
            0..=3 => self.index.saturating_sub(1),
            louder => (self.index + usize::from(louder - 3) * 2).min(STEPS.len() - 1),
        };
        self.sample as f32 / 32_768.0
    }
}

const STEPS: [i32; 89] = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
    73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408,
    449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
    2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630,
    9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794,
    32767,
];

#[cfg(test)]
mod tests;
