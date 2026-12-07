import { PhoneTools } from "@/components/entities/PhoneTools";
import { buttonClass } from "@/components/ui";
import { telHref, uniquePhones } from "@/lib/phone";

function PhoneIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="currentColor">
      <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1z" />
    </svg>
  );
}

/**
 * Big "התקשרות" buttons that open the phone's dialer (docs/entities.md, "כפתור התקשרות"). Touch devices
 * only (`pointer-coarse`): on a desktop a tel: link opens Teams or Skype, and the plain link in the
 * details stays there. The number is already on the page (its view is logged as page.view), so a press
 * hands nothing new over and writes nothing. The first number is the main button, any others secondary; all 48px high (touch targets).
 */
export function CallButtons({ phones, name, max = 3 }: { phones: (string | null | undefined)[]; name?: string | null; max?: number }) {
  const list = uniquePhones(phones).slice(0, max);
  if (!list.length) return null;
  return (
    <div className="hidden flex-wrap gap-2 pointer-coarse:flex">
      {list.map((phone, i) => (
        <a key={phone} href={telHref(phone)!} className={`${buttonClass(i === 0 ? "primary" : "secondary")} ${i === 0 ? "w-full sm:w-auto" : ""}`}>
          <PhoneIcon />
          התקשרות
          <span className="sr-only">{name ? ` אל ${name}` : ""} (פותח את החייגן)</span>
          <span dir="ltr" className="tabular-nums">
            {phone}
          </span>
        </a>
      ))}
    </div>
  );
}

/**
 * The same call, as an icon only, for a row of a list (the number is not printed, to keep the table
 * narrow). Touch devices only, 44px round, with the name for screen readers.
 */
export function CallIcon({ phone, name }: { phone: string | null | undefined; name?: string | null }) {
  const href = telHref(phone);
  if (!href) return null;
  return (
    <a
      href={href}
      className="hidden size-11 shrink-0 items-center justify-center rounded-full border border-brand bg-white text-brand hover:bg-brand/5 pointer-coarse:inline-flex"
    >
      <PhoneIcon />
      <span className="sr-only">
        התקשרות{name ? ` אל ${name}` : ""} (פותח את החייגן)
      </span>
    </a>
  );
}

/**
 * The plain phone link in a details list, dialled the same way as the button. On the desktop it is
 * followed by "send to my phone" and a QR to scan with the phone (PhoneTools, pointer-fine only).
 */
export function PhoneLink({ phone, name }: { phone: string | null | undefined; name?: string | null }) {
  if (!phone) return null;
  const href = telHref(phone);
  if (!href) return <span dir="ltr">{phone}</span>;
  return (
    <span className="inline-flex flex-wrap items-center">
      <a href={href} dir="ltr">
        {phone}
      </a>
      <PhoneTools phone={phone} name={name} />
    </span>
  );
}
