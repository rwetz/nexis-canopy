// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** How loud the computer is, in eight bands from low to high, each on a spring so it lands with a bounce. */

import * as React from "react";
import { hear } from "../backend";

const BANDS = 8;
const zeros = () => Array.from({ length: BANDS }, () => 0);

export class Sound {
  private target = zeros();
  private speed = zeros();
  private last = 0;
  readonly bands = zeros();
  set(levels: readonly number[]) {
    this.target = [...levels];
  }
  /** The bands at a frame's time. Safe to ask twice in one frame. */
  at(time: number): readonly number[] {
    const dt = Math.min(0.034, Math.max(0, (time - this.last) / 1000));
    this.last = Math.max(time, this.last);
    for (let i = 0; i < BANDS && dt > 0; i++) {
      this.speed[i] += ((this.target[i] - this.bands[i]) * 620 - this.speed[i] * 26) * dt;
      this.bands[i] = Math.max(0, this.bands[i] + this.speed[i] * dt);
    }
    return this.bands;
  }
}

/** Listens while `on` and the window can be seen. `wake` changes whenever listening should start over after a long silence. */
export function useSound(on: boolean, wake: unknown): Sound {
  const [sound] = React.useState(() => new Sound());
  const [seen, setSeen] = React.useState(0);
  React.useEffect(() => {
    const look = () => setSeen((n) => n + 1);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, []);
  React.useEffect(() => {
    if (!on || document.hidden) return;
    const stop = hear((l) => sound.set(l));
    return () => {
      stop();
      sound.set(zeros());
    };
  }, [sound, on, wake, seen]);
  return sound;
}
