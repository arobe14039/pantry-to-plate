import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { finishDoorDashSignIn, signOutDoorDash, startDoorDashSignIn } from "@/lib/app.functions";

/** Two-step DoorDash sign-in (dd-cli export-token --start / --finish), run inside the add-on. */
export function DoorDashSignIn({ signedIn, testMode = false }: { signedIn: boolean; testMode?: boolean }) {
  const qc = useQueryClient();
  const start = useServerFn(startDoorDashSignIn);
  const finish = useServerFn(finishDoorDashSignIn);
  const out = useServerFn(signOutDoorDash);
  const [url, setUrl] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ["dd-account"] }), qc.invalidateQueries({ queryKey: ["dd-status"] })]);
  const err = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong");

  const begin = useMutation({
    mutationFn: () => start(),
    onSuccess: (r) => { setUrl(r.url); setAddress(""); if (!testMode) window.open(r.url, "_blank", "noopener"); },
    onError: err,
  });
  const complete = useMutation({
    mutationFn: () => finish({ data: { address } }),
    onSuccess: (r) => {
      toast.success(r.expiresAt ? `Signed in to DoorDash until ${new Date(r.expiresAt).toLocaleString()}` : "Signed in to DoorDash");
      setUrl(null); setAddress(""); return done();
    },
    onError: err,
  });
  const leave = useMutation({ mutationFn: () => out(), onSuccess: () => { toast.success("Signed out"); return done(); }, onError: err });

  if (!url) {
    return (
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" onClick={() => begin.mutate()} disabled={begin.isPending}>
          {begin.isPending ? "Starting…" : signedIn ? "Sign in again" : "Sign in to DoorDash"}
        </Button>
        {signedIn && (
          <Button type="button" variant="outline" onClick={() => leave.mutate()} disabled={leave.isPending}>Sign out</Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border bg-muted/40 p-3">
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          Sign in on the DoorDash page that just opened.{" "}
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline">
            Open it again <ExternalLink className="h-3 w-3" />
          </a>
        </li>
        <li>You'll land on an error page like “localhost refused to connect”. That's expected.</li>
        <li>Copy the whole address from that tab's address bar and paste it here.</li>
      </ol>
      <div className="space-y-1">
        <Label htmlFor="dd-finish">Address after sign-in</Label>
        <textarea
          id="dd-finish"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="http://localhost:4180/oauth2/callback?code=…"
          rows={3}
          className="w-full rounded-md border bg-background px-3 py-2 font-mono text-xs"
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" onClick={() => complete.mutate()} disabled={complete.isPending || address.trim().length < 4}>
          {complete.isPending ? "Finishing…" : "Finish sign-in"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setUrl(null)}>Cancel</Button>
      </div>
      {testMode && <p className="text-xs font-medium text-muted-foreground">Test mode: no DoorDash page opens; paste anything to try the steps.</p>}
      <p className="text-xs text-muted-foreground">This link works for 10 minutes. Sign-ins last about 3 days; you'll need to repeat this when it runs out.</p>
    </div>
  );
}
