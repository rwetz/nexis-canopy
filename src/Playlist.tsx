// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** A private playlist from the songs you play most on one branch. Nothing is made before you press the button that says so. */

import * as React from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  DataBoundary,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Field,
  Icon,
  Input,
  toast,
  useLoad,
} from "@nexis/design";
import { createPlaylist, openPage, type Source } from "./backend";
import type { GenreTree } from "./music/types";
import { songsOn } from "./songs";
import type { Spotify } from "./Spotify";

type Props = { tree: GenreTree; branch: string; label: string; source: Source; /** Draws the branch as a base64 JPEG. */ draw: () => string | null; onClose: () => void };

export function PlaylistDialog({ spotify, ...rest }: Props & { spotify: Spotify }) {
  const { label, onClose } = rest;
  const may = spotify.account?.kind === "connected" && spotify.account.playlists;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Playlist from {label}</DialogTitle>
          <DialogDescription>
            {may ? "Your songs by artists on this branch, most played first. Only you will see the playlist." : "Canopy needs your OK to make private playlists. Sign in once more and Spotify will ask you."}
          </DialogDescription>
        </DialogHeader>
        {may ? (
          <Songs {...rest} full={spotify.full} />
        ) : (
          <DialogFooter>
            <Button
              variant="brand"
              onClick={() => {
                onClose();
                spotify.setDialogOpen(true);
              }}
            >
              Sign in again
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Songs({ tree, branch, label, source, draw, full, onClose }: Props & { full: boolean }) {
  const { state, reload } = useLoad(() => songsOn(tree, branch, source, full), [branch]);
  const [name, setName] = React.useState(`${label} by Canopy`);
  const [without, setWithout] = React.useState<ReadonlySet<string>>(new Set());
  const [cover] = React.useState(() => (full ? draw() : null));
  const [withCover, setWithCover] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const songs = state.status === "ready" ? state.data : [];
  const chosen = songs.filter((s) => !without.has(s.id));
  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url, covered } = await createPlaylist(name, chosen.map((s) => s.id), withCover ? cover : null);
      toast.success("Playlist made", { description: `${name.trim()} is in your Spotify.${covered ? "" : " Spotify did not take the cover."}`, action: { label: "Open", onClick: () => void openPage(url) } });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen.length && name.trim() && !busy) void make();
      }}
    >
      <DataBoundary state={state} onRetry={reload} noun="your songs">
        {(all) =>
          all.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No songs from this branch</EmptyTitle>
                <EmptyDescription>None of the songs you play most or saved are by these artists. Try a bigger genre.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-group">
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
              </Field>
              {cover && (
                <label className="flex cursor-pointer items-center gap-row text-ui">
                  <img src={`data:image/jpeg;base64,${cover}`} alt="" className="size-16 rounded-lg" />
                  <Checkbox checked={withCover} onCheckedChange={(on) => setWithCover(on === true)} />
                  Use this picture of the branch as the cover
                </label>
              )}
              <div role="group" aria-label="Songs" className="flex max-h-64 flex-col overflow-y-auto">
                {all.map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-row rounded-lg px-2 py-1.5 text-ui hover:bg-foreground/6">
                    <Checkbox
                      checked={!without.has(s.id)}
                      onCheckedChange={(on) => {
                        const next = new Set(without);
                        if (on) next.delete(s.id);
                        else next.add(s.id);
                        setWithout(next);
                      }}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{s.name}</span>
                      <span className="truncate text-caption text-muted-foreground">{s.artists.map(([, n]) => n).join(", ")}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )
        }
      </DataBoundary>
      {error && (
        <Alert variant="destructive">
          <Icon name="alert-circle" />
          <AlertTitle>The playlist is not finished</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        {songs.length > 0 && (
          <Button type="submit" variant="brand" disabled={busy || !chosen.length || !name.trim()}>
            {busy ? "Making it" : `Make a playlist with ${chosen.length} ${chosen.length === 1 ? "song" : "songs"}`}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}
