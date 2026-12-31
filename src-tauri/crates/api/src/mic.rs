//! A phone as the microphone. `hark-api` knows nothing about audio, so the app gives it a
//! [`PhoneMicrophone`], the same way it gives it a `CommandSink`.

use std::fmt;
use std::sync::Arc;

use tokio::sync::watch;

/// Where the sound of a phone goes.
pub trait PhoneMicrophone: Send + Sync {
    /// A phone is there to be the microphone, or has gone.
    fn ready(&self, ready: bool);
    /// One packet of its sound.
    fn packet(&self, bytes: &[u8]);
    /// Whether Hark is listening to the phone now, which is when it should send.
    fn wanted(&self) -> watch::Receiver<bool>;
}

/// The app's [`PhoneMicrophone`], cheap to clone.
#[derive(Clone)]
pub struct Microphone(pub Arc<dyn PhoneMicrophone>);

impl fmt::Debug for Microphone {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Microphone")
    }
}
