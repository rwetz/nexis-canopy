// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** Saved songs and followed artists: whether they are, and changing it from a button. */

import * as React from "react";
import { toast } from "@nexis/design";
import { isKept, keep } from "./backend";

/** `kept` is empty until Spotify has answered, and stays so if it does not. */
export function useKept(uris: string[], may: boolean) {
  const key = uris.join(",");
  const [state, setState] = React.useState<{ key: string; kept: Record<string, boolean> }>({ key: "", kept: {} });
  React.useEffect(() => {
    if (!may || !key) return;
    let live = true;
    const asked = key.split(",");
    isKept(asked).then((on) => live && setState({ key, kept: Object.fromEntries(asked.map((u, i) => [u, !!on[i]])) }), () => {});
    return () => {
      live = false;
    };
  }, [key, may]);
  const kept = state.key === key ? state.kept : {};
  const toggle = (uri: string, name: string) => {
    const on = !kept[uri];
    const set = (v: boolean) => setState((s) => ({ key, kept: { ...(s.key === key ? s.kept : {}), [uri]: v } }));
    set(on);
    const artist = uri.startsWith("spotify:artist:");
    keep(uri, on).then(
      () => toast.success(artist ? (on ? `Following ${name}` : `No longer following ${name}`) : on ? `Saved ${name}` : `Removed ${name} from your songs`),
      (e: Error) => {
        set(!on);
        toast.error("Spotify did not change it", { description: e.message });
      },
    );
  };
  return { kept, toggle };
}
