"use client";

import qrcode from "qrcode-generator";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { sendCallToPhone } from "@/app/(app)/call-actions";
import type { SendResult } from "@/lib/call-requests";
import { telHref } from "@/lib/phone";

const QR_OPEN_SECONDS = 60;
const iconButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-white text-accent-dark hover:bg-accent/10 disabled:opacity-50";

/** The QR of a tel: link, as one SVG path (no HTML injected). */
function QrSvg({ href }: { href: string }) {
  const { size, d } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(href);
    qr.make();
    const n = qr.getModuleCount();
    let path = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { size: n + 4, d: path };
  }, [href]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="size-56 bg-white" shapeRendering="crispEdges" role="img" aria-label="ברקוד לחיוג">
      <path d={d} fill="#000" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="7" y="2" width="10" height="20" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

function QrIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="currentColor">
      <path d="M3 3h8v8H3zm2 2v4h4V5zm8-2h8v8h-8zm2 2v4h4V5zM3 13h8v8H3zm2 2v4h4v-4zm8-2h3v3h-3zm3 3h3v3h-3zm-3 3h3v2h-3zm5-6h3v3h-3zm0 6h3v2h-3z" />
    </svg>
  );
}

/**
 * Beside a phone number on the desktop (pointer-fine): send it to my phone, or show it as a QR to scan
 * with the phone's camera (docs/entities.md, "כפתור התקשרות"). Neither hands anything new over: the
 * number is on the page already. Sending is logged as call.sent_to_phone; the QR never leaves the browser.
 */
export function PhoneTools({ phone, name }: { phone: string; name?: string | null }) {
  const href = telHref(phone);
  const [state, send, pending] = useActionState<SendResult | null, FormData>(sendCallToPhone, null);
  const [page, setPage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => setPage(window.location.pathname + window.location.search), []);
  useEffect(() => {
    if (!qrOpen) return;
    const t = setTimeout(() => dialog.current?.close(), QR_OPEN_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [qrOpen]);

  if (!href) return null;
  const who = name ? ` של ${name}` : "";

  return (
    <span className="ms-2 hidden items-center gap-1 align-middle pointer-fine:inline-flex">
      <form action={send} className="inline-flex">
        <input type="hidden" name="phone" value={phone} />
        <input type="hidden" name="label" value={name ?? ""} />
        <input type="hidden" name="page" value={page} />
        <button type="submit" className={iconButton} disabled={pending} title="שליחה לנייד שלי">
          <SendIcon />
          <span className="sr-only">שליחת המספר{who} לנייד שלי</span>
        </button>
      </form>
      <button
        type="button"
        className={iconButton}
        title="ברקוד לחיוג מהנייד"
        onClick={() => {
          dialog.current?.showModal();
          setQrOpen(true);
        }}
      >
        <QrIcon />
        <span className="sr-only">ברקוד לחיוג{who} מהנייד</span>
      </button>
      <span role="status" className="text-xs text-muted">
        {state?.ok ? "נשלח. פתחו את SKEELZ בנייד" : state ? state.error : ""}
      </span>
      <dialog
        ref={dialog}
        onClose={() => setQrOpen(false)}
        aria-labelledby={`qr-${href}`}
        className="m-auto rounded-card border-2 border-line p-6 text-ink backdrop:bg-black/50"
      >
        {qrOpen ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <h2 id={`qr-${href}`} className="text-lg font-bold">
              חיוג מהנייד{who}
            </h2>
            <QrSvg href={href} />
            <p dir="ltr" className="font-medium tabular-nums">
              {phone}
            </p>
            <p className="max-w-64 text-sm text-muted">סרקו במצלמת הנייד ולחצו &quot;התקשר&quot;. הברקוד נסגר מעצמו אחרי דקה.</p>
            <button type="button" className="rounded-full bg-brand px-6 py-2 font-medium text-white" onClick={() => dialog.current?.close()}>
              סגירה
            </button>
          </div>
        ) : null}
      </dialog>
    </span>
  );
}
