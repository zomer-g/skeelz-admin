"use client";

import { useEffect, useState } from "react";

const POLL_MS = 6000;

/** +972541234567 → 0541234567, as people read Israeli numbers; others as they are. */
const local = (n: string) => (n.startsWith("+972") ? `0${n.slice(4)}` : n);

interface Pending {
  href: string;
  phone: string;
  label: string | null;
}

/**
 * The phone side of "שליחה לנייד" (src/lib/call-requests.ts): on a touch device, while the page is open
 * and visible, ask every few seconds whether this user sent a number from the desktop, and offer to call
 * it. A tel: link needs the user's own tap, so it is a button, never an automatic jump. No push and no
 * service worker (docs/pwa.md): with the app closed the number waits up to two minutes, then is gone.
 */
export function CallRequestWatcher() {
  const [call, setCall] = useState<Pending | null>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    let busy = false;
    const ask = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch("/api/call-request", { cache: "no-store" });
        if (res.status === 200) {
          const next = (await res.json()) as Pending;
          if (next.href) setCall(next);
        }
      } catch {
        // offline or signed out: try again on the next tick
      } finally {
        busy = false;
      }
    };
    void ask();
    const timer = setInterval(ask, POLL_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, []);

  return (
    <div role="status" className="contents">
      {call ? (
        <div className="fixed inset-x-3 bottom-3 z-50 flex flex-col gap-3 rounded-card border-2 border-brand bg-white p-4 shadow-lg">
          <p className="font-medium">
            נשלח מהמחשב: התקשרות ל{call.label ? `-${call.label}` : "מספר"}{" "}
            <span dir="ltr" className="tabular-nums">
              {local(call.phone)}
            </span>
          </p>
          <div className="flex gap-2">
            <a href={call.href} onClick={() => setCall(null)} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-brand px-6 font-medium text-white">
              התקשרות
            </a>
            <button type="button" onClick={() => setCall(null)} className="min-h-12 rounded-full border border-line px-5 font-medium">
              ביטול
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
