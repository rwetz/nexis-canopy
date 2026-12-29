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
import { cancelConnect, connect, connection, disconnect, lastPlayed, moreGenres, nowPlaying, openPage } from "./backend";
import type { Library, TimeRange, Track } from "./music/types";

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
    dialogOpen: open,
    setDialogOpen: setOpen,
    changed,
    leave: () =>
      disconnect().then(
        () => {
          onLeave();
          changed();
          toast.success("Spotify disconnected", { description: "Everything loaded from it has been deleted." });
        },
        (e: Error) => toast.error("Could not disconnect", { description: e.message }),
      ),
  };
}
export type Spotify = ReturnType<typeof useSpotify>;

const POLL = 10_000;
/** What is playing, asked for every few seconds while the window is visible, and the last plays on request. */
export function useLive(spotify: Spotify) {
  const may = spotify.account?.kind === "connected" && spotify.account.live;
  const [track, setTrack] = React.useState<Track | null>(null);
  const [recent, setRecent] = React.useState<Track[] | null>(null);
  React.useEffect(() => {
    if (!may) return;
    let timer = 0;
    let live = true;
    const ask = async () => {
      let next = POLL;
      if (!document.hidden) {
        try {
          const now = await nowPlaying();
          if (live) setTrack((t) => (t?.id === now?.id ? t : now));
        } catch {
          next = POLL * 6; // an extra: it tries again later instead of complaining
          if (live) setTrack(null);
        }
      }
      if (live) timer = window.setTimeout(ask, next);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
      setTrack(null);
      setRecent(null);
    };
  }, [may]);
  const toggleRecent = () => {
    if (recent) return setRecent(null);
    lastPlayed().then(setRecent, (e: Error) => toast.error("Could not load your last plays", { description: e.message }));
  };
  return { may, track, recent, toggleRecent };
}

/** Seconds to wait after each failure in a row. After the last one, a button. */
const AGAIN = [5, 15, 40];

/**
 * Looks up the genres still missing, a few at a time, so the tree fills in
 * while you look at it. Changing the range or closing stops it.
 */
export function useGenreFill(library: Library | null, range: TimeRange) {
  const [found, setFound] = React.useState<Record<string, string[]>>({});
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
          if (Object.values(step.genres).some((g) => g.length > 0)) setFound((f) => ({ ...f, ...step.genres }));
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
    () => library && { ...library, artists: library.artists.map((a) => ({ ...a, genres: found[a.id]?.length ? found[a.id] : a.genres, looking: !!a.looking && !over })) },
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
  const [clientId, setClientId] = React.useState(spotify.account && "clientId" in spotify.account ? spotify.account.clientId : "");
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
      ? `Connected${account.name ? ` as ${account.name}` : ""}. Disconnecting deletes everything loaded from Spotify.`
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
      {account?.kind === "connected" && !account.live && (
        <SettingRow label="What you are playing" description="Sign in once more to let Canopy read the current song and your last 50 plays. It only reads." align="stretch" className="grid-cols-1">
          <Button variant="secondary" size="sm" className="justify-self-start" onClick={() => spotify.setDialogOpen(true)}>
            Allow
          </Button>
        </SettingRow>
      )}
    </SettingsGroup>
  );
}
