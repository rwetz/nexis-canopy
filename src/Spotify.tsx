// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** Connecting Spotify: the state, the guided dialog and the settings rows. */

import * as React from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Icon,
  Input,
  SettingRow,
  SettingsGroup,
  Spinner,
  toast,
  useLoad,
} from "@nexis/design";
import { type Action, cancelConnect, connect, connection, control, disconnect, hasGenius, lastPlayed, moreGenres, nowPlaying, openPage, profile, type Profile, setGenius } from "./backend";
import type { Genres, Library, Playing, Track } from "./music/types";

const GENIUS = "https://genius.com/api-clients";
const DASHBOARD = "https://developer.spotify.com/dashboard";
/** Spotify wants a port here but accepts any port at sign-in, so this one is only an example that passes its form. */
const REDIRECT = "http://127.0.0.1:8000/callback";

/** `onChange` runs whenever the account is a different one, to load its tree; `onLeave` when it is forgotten. */
export function useSpotify(onChange: () => void, onLeave: () => void) {
  const { state, reload } = useLoad(connection, []);
  const [open, setOpen] = React.useState(false);
  const changed = () => {
    reload();
    onChange();
  };
  return {
    account: state.status === "ready" ? state.data : null,
    error: state.status === "error" ? state.error.message : null,
    reload,
    /** Signed in with every permission this version asks for. */
    full: state.status === "ready" && state.data.kind === "connected" && state.data.full,
    dialogOpen: open,
    setDialogOpen: setOpen,
    changed,
    leave: () =>
      disconnect().then(
        () => {
          onLeave();
          changed();
          toast.success("Spotify disconnected", { description: "Everything loaded from it has been deleted. Your client ID is kept, so connecting again is one click." });
        },
        (e: Error) => toast.error("Could not disconnect", { description: e.message }),
      ),
  };
}
export type Spotify = ReturnType<typeof useSpotify>;

/** Spotify has no way to tell an app that the song changed, so it has to be asked. In milliseconds: in front, behind another window, after a failure. */
const POLL = { front: 5_000, behind: 10_000, failed: 30_000 };
/** Where the song is: read it with `heardTo`. */
export type Clock = { at: number; length: number; since: number; on: boolean };
export const heardTo = (c: Clock) => Math.min(c.length, c.at + (c.on ? performance.now() - c.since : 0));
export type LiveStatus = "off" | "expired" | "ask" | "loading" | "error" | "idle" | "playing";

/** What is playing, asked for while the window can be seen, and the last plays on request. */
export function useLive(spotify: Spotify) {
  const { account } = spotify;
  const may = account?.kind === "connected" && account.live;
  const [now, setNow] = React.useState<{ playing: Playing | null; error: string | null } | null>(null);
  const [recent, setRecent] = React.useState<Track[] | null>(null);
  // moves all the time, so it is kept out of the state
  const clock = React.useRef<Clock | null>(null);
  const askNow = React.useRef<() => void>(() => {});
  const [asked, retry] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!may) return;
    let timer = 0;
    let live = true;
    let failures = 0;
    let busy = false;
    const ask = async () => {
      clearTimeout(timer);
      if (busy || document.hidden) return; // coming back into view asks again
      busy = true;
      let next = document.hasFocus() ? POLL.front : POLL.behind;
      try {
        const playing = await nowPlaying();
        if (!live) return;
        failures = 0;
        clock.current = playing && playing.at !== null && playing.length ? { at: playing.at, length: playing.length, since: performance.now(), on: playing.on } : null;
        // right after the end of this song, if that is sooner
        if (playing?.on && playing.length !== null && playing.at !== null) next = Math.min(next, Math.max(0, playing.length - playing.at) + 600);
        setNow((was) => (was && !was.error && was.playing?.on === playing?.on && was.playing?.kind === playing?.kind && was.playing?.track?.id === playing?.track?.id && was.playing?.title === playing?.title ? was : { playing, error: null }));
      } catch (e) {
        if (!live) return;
        next = POLL.failed;
        // one missed answer is not worth a word
        if (++failures > 1) setNow({ playing: null, error: e instanceof Error ? e.message : String(e) });
        else next = POLL.behind;
      } finally {
        busy = false;
      }
      timer = window.setTimeout(ask, next);
    };
    void ask();
    const back = () => void ask();
    askNow.current = back;
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
      setNow(null);
      setRecent(null);
    };
  }, [may, asked]);
  const toggleRecent = () => {
    if (recent) return setRecent(null);
    lastPlayed().then(setRecent, (e: Error) => toast.error("Could not load your last plays", { description: e.message }));
  };
  /** Ask Spotify's player to do something. The card shows it at once and asks again right after. */
  const act = async (action: Action, at?: number) => {
    const flip = action === "play" || action === "pause" ? action === "play" : null;
    if (clock.current && (flip !== null || at !== undefined)) clock.current = { ...clock.current, at: at ?? heardTo(clock.current), since: performance.now(), on: flip ?? clock.current.on };
    if (flip !== null) setNow((n) => (n?.playing ? { ...n, playing: { ...n.playing, on: flip } } : n));
    try {
      await control(action, at);
    } catch (e) {
      toast.error("Spotify did not do that", { description: e instanceof Error ? e.message : String(e) });
    }
    setTimeout(() => askNow.current(), 500); // its answer lags a little behind its player
  };
  const status: LiveStatus = !account ? (spotify.error ? "error" : "loading") : account.kind === "none" ? "off" : account.kind === "expired" ? "expired" : !account.live ? "ask" : !now ? "loading" : now.error ? "error" : now.playing ? "playing" : "idle";
  return {
    may,
    clock,
    act,
    /** Something else changed what plays. */
    refresh: () => setTimeout(() => askNow.current(), 700),
    status,
    playing: now?.playing ?? null,
    error: now?.error ?? spotify.error,
    retry: () => {
      if (spotify.error) spotify.reload();
      retry();
    },
    recent,
    toggleRecent,
  };
}
export type Live = ReturnType<typeof useLive>;

/** The listener's name and picture. The name alone until, or unless, Spotify answers. */
export function useProfile(spotify: Spotify): Profile | null {
  const name = spotify.account?.kind === "connected" ? spotify.account.name : null;
  const connected = spotify.account?.kind === "connected";
  const [me, setMe] = React.useState<Profile | null>(null);
  React.useEffect(() => {
    if (!connected) return;
    let live = true;
    profile().then((p) => live && setMe(p), () => {});
    return () => {
      live = false;
      setMe(null);
    };
  }, [connected]);
  return connected ? { name: me?.name ?? name, image: me?.image ?? null } : null;
}

/** Seconds to wait after each failure in a row. After the last one, a button. */
const AGAIN = [5, 15, 40];

/**
 * Looks up the genres still missing, a few at a time, so the tree fills in
 * while you look at it. Changing the range or closing stops it.
 */
export function useGenreFill(library: Library | null, range: string) {
  const [found, setFound] = React.useState<Record<string, Genres>>({});
  const [progress, setProgress] = React.useState<{ of: Library; waiting: number; stuck: string | null } | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!library?.waiting) return;
    let live = true;
    void (async () => {
      let waiting = library.waiting;
      let failures = 0;
      setProgress({ of: library, waiting, stuck: null });
      while (live && waiting > 0) {
        try {
          const step = await moreGenres(range);
          if (!live) return;
          waiting = step.waiting;
          failures = 0;
          if (Object.values(step.genres).some((g) => g.genres.length + (g.near?.length ?? 0) > 0)) setFound((f) => ({ ...f, ...step.genres }));
          setProgress({ of: library, waiting, stuck: null });
        } catch (e) {
          if (!live) return;
          if (failures < AGAIN.length) {
            await new Promise((r) => setTimeout(r, AGAIN[failures++] * 1000));
            continue;
          }
          setProgress({ of: library, waiting, stuck: e instanceof Error ? e.message : String(e) });
          return;
        }
      }
    })();
    return () => {
      live = false;
    };
    // `range` belongs to `library`: a new range always brings a new library
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, attempt]);

  const now = progress && progress.of === library ? progress : null;
  const over = now?.waiting === 0;
  const filled = React.useMemo(
    () => library && { ...library, artists: library.artists.map((a) => ({ ...a, ...found[a.id], looking: !!a.looking && !over })) },
    [library, found, over],
  );
  return { library: filled, waiting: now?.waiting ?? 0, stuck: now?.stuck ?? null, resume: () => setAttempt((n) => n + 1) };
}

export function ConnectDialog({ spotify }: { spotify: Spotify }) {
  return (
    <Dialog open={spotify.dialogOpen} onOpenChange={spotify.setDialogOpen}>
      <DialogContent>
        {/* mounted per opening, so it always starts fresh */}
        <ConnectForm spotify={spotify} />
      </DialogContent>
    </Dialog>
  );
}

function ConnectForm({ spotify }: { spotify: Spotify }) {
  const saved = spotify.account?.clientId ?? "";
  const [clientId, setClientId] = React.useState(saved);
  // with a client ID from last time there is nothing to fill in
  const [steps, setSteps] = React.useState(!saved);
  const [phase, setPhase] = React.useState<"form" | "waiting">("form");
  const [error, setError] = React.useState<string | null>(null);
  const waiting = React.useRef(false);

  // closing the dialog gives up on the sign-in
  React.useEffect(
    () => () => {
      if (waiting.current) cancelConnect().catch(() => {});
    },
    [],
  );

  const start = async () => {
    setError(null);
    setPhase("waiting");
    waiting.current = true;
    try {
      const now = await connect(clientId);
      waiting.current = false;
      spotify.setDialogOpen(false);
      spotify.changed();
      toast.success(now.kind === "connected" && now.name ? `Connected as ${now.name}` : "Spotify connected");
    } catch (e) {
      // `false` here means Cancel was pressed: nothing to report
      if (waiting.current) setError(e instanceof Error ? e.message : String(e));
      waiting.current = false;
      setPhase("form");
    }
  };

  if (phase === "waiting")
    return (
      <>
        <DialogHeader>
          <DialogTitle>Finish in your browser</DialogTitle>
          <DialogDescription>Spotify's sign-in page is open there. Agree, then come back: your tree grows as soon as Spotify answers.</DialogDescription>
        </DialogHeader>
        <div role="status" className="flex items-center gap-row text-ui text-muted-foreground">
          <Spinner /> Waiting for Spotify
        </div>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              waiting.current = false;
              cancelConnect().catch(() => {});
            }}
          >
            Cancel
          </Button>
        </DialogFooter>
      </>
    );

  if (!steps)
    return (
      <>
        <DialogHeader>
          <DialogTitle>Sign in to Spotify</DialogTitle>
          <DialogDescription>Canopy remembers your client ID, so this is all there is to it. It reads what you play, save and follow, and your playlists. It only plays, saves, follows or makes a playlist when you press a button for it.</DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <Icon name="alert-circle" />
            <AlertTitle>Not connected</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setSteps(true)}>
            Use another client ID
          </Button>
          <Button variant="brand" onClick={() => void start()}>
            Sign in with Spotify
          </Button>
        </DialogFooter>
      </>
    );

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (clientId.trim()) void start();
      }}
    >
      <DialogHeader>
        <DialogTitle>Connect Spotify</DialogTitle>
        <DialogDescription>Spotify asks every personal app to have its own free entry in its dashboard. You need Spotify Premium, and you only do this once.</DialogDescription>
      </DialogHeader>
      <ol className="flex list-decimal flex-col gap-group pl-5 text-ui marker:text-muted-foreground">
        <li>
          <div className="flex flex-col items-start gap-inline">
            <span>Create an app in the Spotify dashboard. Any name works.</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => void openPage(DASHBOARD)}>
              Open the dashboard
            </Button>
          </div>
        </li>
        <li>
          <div className="flex flex-col gap-inline">
            <span>Under Redirect URIs, add this address exactly. If it asks which API, pick Web API.</span>
            <CopyLine text={REDIRECT} />
          </div>
        </li>
        <li>
          <Field label="Paste the app's client ID" hint="Not the client secret: Canopy never needs that." error={error && error.includes("client ID") ? error : null}>
            <Input value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
          </Field>
        </li>
      </ol>
      {error && !error.includes("client ID") && (
        <Alert variant="destructive">
          <Icon name="alert-circle" />
          <AlertTitle>Not connected</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <Button type="submit" variant="brand" disabled={!clientId.trim()}>
          Sign in with Spotify
        </Button>
      </DialogFooter>
    </form>
  );
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="flex items-center gap-inline">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1.5 font-mono text-ui break-all select-text">{text}</code>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? "Copied" : "Copy the address"}
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => toast.error("Could not copy. Select the address instead."))}
      >
        <Icon name={copied ? "check" : "copy"} swap />
      </Button>
    </div>
  );
}

export function SpotifySettings({ spotify }: { spotify: Spotify }) {
  const { account, error } = spotify;
  const text = error
    ? error
    : account?.kind === "connected"
      ? `Your tree is grown from Spotify data${account.name ? `, signed in as ${account.name}` : ""}. Disconnecting deletes everything loaded from it.`
      : account?.kind === "expired"
        ? "Spotify has signed Canopy out. Sign in again to see your tree."
        : "You are looking at a sample library.";
  return (
    <SettingsGroup title="Spotify">
      <SettingRow label="Account" description={text} align="stretch" className="grid-cols-1">
        <div className="flex flex-wrap gap-inline">
          {error && (
            <Button variant="secondary" size="sm" onClick={spotify.reload}>
              Retry
            </Button>
          )}
          {(account?.kind === "none" || account?.kind === "expired") && (
            <Button variant="brand" size="sm" onClick={() => spotify.setDialogOpen(true)}>
              {account.kind === "expired" ? "Sign in again" : "Connect Spotify"}
            </Button>
          )}
          {account && account.kind !== "none" && (
            <Button variant="secondary" size="sm" onClick={() => void spotify.leave()}>
              Disconnect
            </Button>
          )}
        </div>
      </SettingRow>
      {account?.kind === "connected" && !account.full && (
        <SettingRow label="More from Spotify" description="Sign in once more for play controls, forgotten artists, trees from your playlists, saving songs and podcasts." align="stretch" className="grid-cols-1">
          <Button variant="secondary" size="sm" className="justify-self-start" onClick={() => spotify.setDialogOpen(true)}>
            Allow
          </Button>
        </SettingRow>
      )}
    </SettingsGroup>
  );
}

/** The one source that needs a token of the listener's own. */
export function GeniusSettings({ spotify }: { spotify: Spotify }) {
  const { state, reload } = useLoad(hasGenius, []);
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const on = state.status === "ready" && state.data;

  const save = async (next: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await setGenius(next);
      setToken("");
      reload();
      if (next) {
        spotify.changed();
        toast.success("Genius connected", { description: "Canopy now asks it about the artists nobody else knows." });
      } else toast.success("Genius token removed");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <SettingsGroup title="Genius">
      <SettingRow
        label="Small artists"
        description={
          on
            ? "Genius is asked about artists no other source knows. It gets their names, never your account."
            : "Genius knows small artists that other sources miss. It needs a free token of your own: create an API client there (any name and website address will do), then press Generate Access Token."
        }
        align="stretch"
        className="grid-cols-1"
      >
        {on ? (
          <div className="flex flex-col items-start gap-inline">
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void save(null)}>
              Remove token
            </Button>
            {error && <p className="text-ui text-destructive">{error}</p>}
          </div>
        ) : (
          <form
            className="flex flex-col gap-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (token.trim() && !busy) void save(token.trim());
            }}
          >
            <Field label="Client access token" hint="Kept in your system's keychain." error={error ?? (state.status === "error" ? state.error.message : null)}>
              <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
            </Field>
            <div className="flex flex-wrap gap-inline">
              <Button type="submit" variant="brand" size="sm" disabled={!token.trim() || busy}>
                {busy ? "Checking" : "Save"}
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => void openPage(GENIUS)}>
                Get a token
              </Button>
            </div>
          </form>
        )}
      </SettingRow>
    </SettingsGroup>
  );
}
