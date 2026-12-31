//! Joins the phone's sound, which comes in over the relay link, to the microphone Hark
//! listens with.

use std::sync::{Arc, OnceLock};

use hark_api::{Microphone, PhoneMicrophone};
use hark_audio::phone::PHONE;
use tokio::sync::watch;

struct Phone {
    wanted: watch::Sender<bool>,
}

impl PhoneMicrophone for Phone {
    fn ready(&self, ready: bool) {
        PHONE.set_ready(ready);
    }

    fn packet(&self, bytes: &[u8]) {
        PHONE.packet(bytes);
    }

    fn wanted(&self) -> watch::Receiver<bool> {
        self.wanted.subscribe()
    }
}

/// The phone, for the server that phones connect to. The same one for every start.
pub fn phone_microphone() -> Microphone {
    static ONE: OnceLock<Microphone> = OnceLock::new();
    ONE.get_or_init(|| {
        let wanted = watch::channel(false).0;
        let tell = wanted.clone();
        PHONE.on_wanted(move |on| {
            tell.send_replace(on);
        });
        Microphone(Arc::new(Phone { wanted }))
    })
    .clone()
}
