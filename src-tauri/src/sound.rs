// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! What the computer is playing, boiled down to eight loudness numbers from
//! low to high. The sound itself is never kept, saved or sent anywhere: each
//! sample goes through the filters and is gone.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

pub const BANDS: usize = 8;
pub type Levels = [f32; BANDS];
const CENTRES: Levels = [60.0, 130.0, 280.0, 600.0, 1200.0, 2500.0, 5000.0, 10000.0];

/// One band-pass filter (the RBJ cookbook's, 0 dB at its centre).
#[derive(Clone, Copy, Default)]
struct Band {
    b0: f32,
    a1: f32,
    a2: f32,
    x: [f32; 2],
    y: [f32; 2],
    sum: f32,
}

impl Band {
    fn new(centre: f32, rate: f32) -> Self {
        let w = std::f32::consts::TAU * (centre / rate).min(0.45);
        let alpha = w.sin() / (2.0 * 1.1);
        let a0 = 1.0 + alpha;
        Self { b0: alpha / a0, a1: -2.0 * w.cos() / a0, a2: (1.0 - alpha) / a0, ..Self::default() }
    }
    fn push(&mut self, x: f32) {
        let y = self.b0 * (x - self.x[1]) - self.a1 * self.y[0] - self.a2 * self.y[1];
        self.x = [x, self.x[0]];
        self.y = [y, self.y[0]];
        self.sum += y * y;
    }
}

pub struct Meter {
    bands: [Band; BANDS],
    count: u32,
    /// The loudest lately, so quiet listening moves the picture as much as loud.
    peak: f32,
}

const SILENCE: f32 = 0.0004;

impl Meter {
    pub fn new(rate: f32) -> Self {
        Self { bands: CENTRES.map(|c| Band::new(c, rate)), count: 0, peak: 0.02 }
    }
    pub fn push(&mut self, sample: f32) {
        if !sample.is_finite() {
            return;
        }
        for b in &mut self.bands {
            b.push(sample);
        }
        self.count += 1;
    }
    /// The levels since the last call, each 0 to 1. All zero in silence.
    pub fn take(&mut self) -> Levels {
        let n = self.count.max(1) as f32;
        let mut out = [0.0; BANDS];
        for (i, b) in self.bands.iter_mut().enumerate() {
            // music has less energy the higher it goes: lift the top to match
            out[i] = (b.sum / n).sqrt() * (1.0 + i as f32 * 0.45);
            b.sum = 0.0;
        }
        self.count = 0;
        let loudest = out.iter().copied().fold(0.0, f32::max);
        if loudest < SILENCE {
            return [0.0; BANDS];
        }
        self.peak = (self.peak * 0.997).max(loudest).max(0.004);
        out.map(|v| (v / self.peak).clamp(0.0, 1.0).powf(0.8))
    }
}

/// Listens on a thread of its own, one at a time.
#[derive(Default)]
pub struct Listener(Arc<AtomicU64>);

impl Listener {
    pub fn stop(&self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }

    /// Calls `send` about 45 times a second until it returns false, `stop` is
    /// called, or it has been quiet for minutes: an open capture can keep the
    /// computer awake, so silence must not hold one.
    #[cfg(windows)]
    pub fn start(&self, send: impl Fn(Levels) -> bool + Send + 'static) -> Result<(), String> {
        let turn = Arc::clone(&self.0);
        let mine = turn.fetch_add(1, Ordering::SeqCst) + 1;
        std::thread::Builder::new()
            .name("sound".into())
            .spawn(move || capture::run(move || turn.load(Ordering::SeqCst) == mine, send))
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    #[cfg(not(windows))]
    pub fn start(&self, _send: impl Fn(Levels) -> bool + Send + 'static) -> Result<(), String> {
        Err("Canopy can only hear the computer on Windows for now.".into())
    }
}

#[cfg(windows)]
mod capture {
    use super::{Levels, Meter, BANDS};
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::thread::sleep;
    use std::time::{Duration, Instant};

    const TICK: Duration = Duration::from_millis(22);
    const QUIET: Duration = Duration::from_secs(180);

    pub fn run(wanted: impl Fn() -> bool, send: impl Fn(Levels) -> bool) {
        let host = cpal::default_host();
        let mut heard = Instant::now();
        while wanted() && heard.elapsed() < QUIET {
            let broken = Arc::new(AtomicBool::new(false));
            let opened = host.default_output_device().and_then(|d| open(&d, &broken).map(|(s, m)| (d.id().ok(), s, m)));
            let Some((id, _stream, meter)) = opened else {
                sleep(Duration::from_secs(2));
                continue;
            };
            let mut checked = Instant::now();
            let mut still = false;
            while wanted() && heard.elapsed() < QUIET && !broken.load(Ordering::Relaxed) {
                sleep(TICK);
                let levels = meter.lock().unwrap_or_else(|e| e.into_inner()).take();
                let silent = levels == [0.0; BANDS];
                if !silent {
                    heard = Instant::now();
                }
                // one zero is enough to settle the picture
                if !(silent && still) && !send(levels) {
                    return;
                }
                still = silent;
                // headphones plugged in: follow the new output
                if checked.elapsed() > Duration::from_secs(2) {
                    checked = Instant::now();
                    if host.default_output_device().and_then(|d| d.id().ok()) != id {
                        break;
                    }
                }
            }
        }
    }

    /// An input stream on an output device is Windows' loopback: it hears what
    /// the device plays, not the microphone.
    fn open(device: &cpal::Device, broken: &Arc<AtomicBool>) -> Option<(cpal::Stream, Arc<Mutex<Meter>>)> {
        let config = device.default_output_config().ok()?;
        if config.sample_format() != cpal::SampleFormat::F32 {
            return None;
        }
        let channels = usize::from(config.channels()).max(1);
        let config: cpal::StreamConfig = config.into();
        let meter = Arc::new(Mutex::new(Meter::new(config.sample_rate as f32)));
        let (fill, fail) = (Arc::clone(&meter), Arc::clone(broken));
        let stream = device
            .build_input_stream(
                config,
                move |data: &[f32], _: &_| {
                    let mut m = fill.lock().unwrap_or_else(|e| e.into_inner());
                    for frame in data.chunks(channels) {
                        m.push(frame.iter().sum::<f32>() / channels as f32);
                    }
                },
                move |e: cpal::Error| {
                    // a skipped buffer is nothing; anything else means start over
                    if e.kind() != cpal::ErrorKind::Xrun {
                        fail.store(true, Ordering::Relaxed);
                    }
                },
                None,
            )
            .ok()?;
        stream.play().ok()?;
        Some((stream, meter))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tone_moves_its_own_band_and_silence_moves_none() {
        let loudest = |hz: f32| {
            let mut m = Meter::new(48_000.0);
            (0..4800).for_each(|i| m.push((i as f32 / 48_000.0 * hz * std::f32::consts::TAU).sin() * 0.1));
            let l = m.take();
            (0..BANDS).max_by(|a, b| l[*a].total_cmp(&l[*b])).unwrap()
        };
        assert_eq!((loudest(60.0), loudest(1200.0), loudest(10_000.0)), (0, 4, 7));
        let mut m = Meter::new(48_000.0);
        (0..4800).for_each(|_| m.push(0.0));
        assert_eq!(m.take(), [0.0; BANDS]);
    }
}
