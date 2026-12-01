/**
 * The external API's contract in one place: the limits the code enforces and the
 * docs page (/api-docs) shows, and the webhook event types. Change a number here
 * and both follow.
 */

/** A shared token shorter than this is ignored, and that side of the API stays off. */
export const MIN_TOKEN_LENGTH = 32;

export const API_LIMITS = {
  perIpPerMinute: 60,
  perTokenPerHour: 1000,
  /** /metrics recomputes the whole funnel, so it gets a tighter shared budget. */
  metricsPerMinute: 10,
  authFailures: 10,
  authFailureWindowMin: 10,
  lockoutMin: 15,
  defaultPageSize: 50,
  maxPageSize: 100,
  maxPage: 1000,
  maxRangeDays: 366,
} as const;

export const WEBHOOK_LIMITS = {
  timeoutSec: 10,
  /** Waits before each retry, in minutes; after the last one the event is marked failed. */
  retryDelaysMin: [1, 5, 30, 120, 360, 720] as number[],
  /** Receivers should refuse a signature older than this. */
  signatureToleranceSec: 300,
  retentionDays: 30,
  summaryHourIsrael: 7,
  /** The same source's failure is reported again only after this many hours. */
  failureRepeatHours: 6,
  /** More changes than this in one sync pass (a mirror rebuild) are recorded silently, not sent. */
  floodThreshold: 1000,
  /** Deliveries attempted per worker minute. */
  batchPerMinute: 20,
} as const;

export const WEBHOOK_EVENTS = [
  { type: "application.created", label: "הגשה חדשה או השמה חדשה" },
  { type: "application.status_changed", label: "סטטוס של הגשה השתנה" },
  { type: "job.created", label: "משרה חדשה" },
  { type: "job.status_changed", label: "משרה עלתה לאתר או ירדה ממנו (PStatus__c)" },
  { type: "sync.failed", label: "סנכרון מ-Salesforce, Google או SMOOV נכשל" },
  { type: "summary.daily", label: "סיכום של אתמול, כל בוקר" },
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number]["type"];

/* ------------------------------------------------------------ SKEELZ Connect */

/*
 * The common contract of the three SKEELZ apps (docs/connect-api.md). This file is
 * the one source for this app's part of it: the scopes, the keys that live outside
 * the database, the endpoints, the docs page (/api-docs) and /api/v1/openapi.json.
 */

/** This app's name in the contract: in key prefixes (`sk_admin_…`) and in the ping. */
export const APP = "admin" as const;
export const PEERS = ["crm", "site"] as const;
export type Peer = (typeof PEERS)[number];

export const PEER_LABELS: Record<Peer, string> = { crm: "CRM (skeelz-crm)", site: "האתר (skeelz-site)" };

export const API_SCOPES = [
  { scope: "jobs:read", label: "משרות: רשימה ומשרה אחת, עם ספירת הגשות וחשיפה באתר" },
  { scope: "metrics:read", label: "מדדים מצטברים: המשפך של לשונית המועמדים, הגשות לפי יום ולפי משרה, הגשות מהאתר לפי מקור, ותנועה באתר" },
  {
    scope: "records:read",
    label: "נתונים מפורטים: הגשה אחת ומועמד אחד לכל שורה (מזהים, משרה, סטטוס, תאריכים, מקום וכישורים), בלי שמות ופרטי קשר",
  },
  {
    scope: "people:read",
    label: "פרטים אישיים: שם, מייל וטלפון של המועמדים בנתונים המפורטים (עם records:read, ?include=people). נרשם ביומן ונספר במכסת הייצוא היומית של מי שהנפיק",
  },
  { scope: "site-feed:read", label: "הפיד של האתר החדש: המשרות הפעילות עם תוכן דף המשרה" },
  {
    scope: "staff:read",
    label: "נתוני עובדים: שעות ומשימות לפי עובד וחודש (מאנדיי ו-Salesforce). רק אדמין שהוא גם מנהל עובדים מנפיק, והמפתח עובד רק כל עוד הוא מנהל עובדים",
  },
] as const;

/** Scopes only a staff manager may put on a key, checked again on every call (lib/api/staff.ts). */
export const STAFF_SCOPES: readonly ApiScope[] = ["staff:read"];

/**
 * Scopes that hand out people's details: never on an env key, and every call re-checks that the issuer
 * is still an active admin and counts the people against their daily export budget (lib/api/people.ts).
 */
export const PEOPLE_SCOPES: readonly ApiScope[] = ["people:read"];

export type ApiScope = (typeof API_SCOPES)[number]["scope"];

export const isApiScope = (v: unknown): v is ApiScope => API_SCOPES.some((s) => s.scope === v);

/**
 * Shared tokens set in the server's env before keys were issued in the UI. They keep
 * working as keys with these scopes; the UI lists them but cannot revoke them.
 * API_TOKEN deliberately does not open the site feed.
 */
export const LEGACY_KEYS: { env: string; scopes: ApiScope[]; note: string }[] = [
  { env: "API_TOKEN", scopes: ["jobs:read", "metrics:read"], note: "הטוקן המשותף הוותיק של ה-API הנכנס." },
  { env: "API_TOKEN_PREVIOUS", scopes: ["jobs:read", "metrics:read"], note: "בזמן החלפה של API_TOKEN: הטוקן הקודם ממשיך לעבוד עד שמוחקים את המשתנה." },
  { env: "SITE_FEED_TOKEN", scopes: ["site-feed:read"], note: "הטוקן של האתר החדש לפיד המשרות." },
];

/** `sk_admin_` + 43 characters: base64url of 32 random bytes. */
export const KEY_PREFIX = `sk_${APP}_`;
export const KEY_RANDOM_BYTES = 32;
/** Characters after KEY_PREFIX kept and shown in lists, so a key can be recognised without being usable. */
export const KEY_SHOWN_CHARS = 8;
export const KEY_EXPIRY_DAYS = [30, 90, 365] as const;

export const CONNECT_LIMITS = {
  /** Outbound calls to a peer app give up after this. */
  peerTimeoutMs: 5000,
  /** A peer's answer larger than this is refused; a call may raise it (the site's job feed: 10 MB). */
  peerMaxBytes: 5 * 1024 * 1024,
  /** last_used_at is written at most this often per key. */
  lastUsedEveryMin: 1,
  /** The unauthenticated openapi.json, per address. */
  openapiPerIpPerMinute: 30,
} as const;

/** Who may call an endpoint: anyone, any valid key, or a key holding that scope. */
export type EndpointAuth = "public" | "any" | ApiScope;

type Schema = Record<string, unknown>;

export interface ParamSpec {
  name: string;
  in: "query" | "path";
  schema: Schema;
  /** Hebrew, for the docs page and the OpenAPI description. */
  description: string;
  defaultLabel?: string;
}

export interface EndpointSpec {
  method: "GET";
  /** OpenAPI style: `{id}` for a path parameter. */
  path: string;
  auth: EndpointAuth;
  summary: string;
  description: string;
  params: ParamSpec[];
  /** Counted against the tighter shared budget (API_LIMITS.metricsPerMinute). */
  heavy?: boolean;
  /** Left out of the public openapi.json; documented only on /api-docs, behind the sign-in (the staff endpoints). */
  internal?: boolean;
  response: Schema;
}

const str = { type: "string" };
const strOrNull = { type: ["string", "null"] };
const int = { type: "integer" };
const bool = { type: "boolean" };
const obj = (properties: Record<string, Schema>, extra: Schema = {}): Schema => ({ type: "object", properties, ...extra });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });

const SCHEMAS: Record<string, Schema> = {
  Error: obj(
    { error: obj({ code: { type: "string", description: "snake_case" }, message: str }, { required: ["code", "message"] }) },
    { required: ["error"] },
  ),
  Job: obj({
    id: { type: "string", description: "Salesforce Case id" },
    case_number: strOrNull,
    title: strOrNull,
    company: strOrNull,
    site_job_key: { type: ["string", "null"], description: "The 24-hex id in the public job URL" },
    url: strOrNull,
    paid: bool,
    active: bool,
    marked: { type: "boolean", description: "The site's crown / featured mark (isMarked_cambium in Salesforce)" },
    manage_status: strOrNull,
    created_at: { type: ["string", "null"], format: "date-time" },
    updated_at: { type: ["string", "null"], format: "date-time" },
  }),
  Application: obj({
    id: { type: "string", description: "Salesforce Case id" },
    case_number: strOrNull,
    job_id: { type: ["string", "null"], description: "The job's Salesforce Case id (ParentId)" },
    job_title: strOrNull,
    company: strOrNull,
    candidate_id: { type: ["string", "null"], description: "The candidate's Salesforce Contact id" },
    status: strOrNull,
    reject_reasons: {
      type: "array",
      items: str,
      description: "סיבת הדחייה (חוסר התאמה in Salesforce), as the labels Salesforce shows; empty when none was recorded",
    },
    paid: bool,
    fast_applied: { type: "boolean", description: "הגשה מהירה (the site's one-click apply)" },
    candidate_has_cv: { type: ["boolean", "null"], description: "The candidate's קו\"ח checkbox; null with no Contact" },
    owner: { type: ["string", "null"], description: "The staff member who owns the Case" },
    created_at: { type: "string", format: "date-time" },
    closed_at: { type: ["string", "null"], format: "date-time" },
    accepted_at: { type: ["string", "null"], format: "date-time", description: "When the status became התקבל" },
    start_date: { type: ["string", "null"], format: "date" },
    site_source: {
      ...obj({
        channel: { type: "string", description: "GA's default channel group, e.g. Paid Social, Organic Search, Direct" },
        source: str,
        medium: str,
        campaign: { type: "string", description: "The session's UTM campaign, or GA's (direct) / (organic) / (referral)" },
        device: { type: "string", description: "mobile, desktop or tablet" },
        applicant_type: { type: "string", enum: ["registered", "guest"] },
        ambiguous: { type: "boolean", description: "Another event of the same job and minute, with other attributes, was a candidate too" },
      }),
      type: ["object", "null"],
      description:
        "Where a site application came from, by Google Analytics: the application event of the same job, applicant type and minute (from 9.11.2026). null when no event matched — measurement blocked in the browser, a Case created outside the site, or an older one.",
    },
    candidate: {
      ...obj({ name: strOrNull, email: strOrNull, phone: strOrNull }),
      description: "Only with include=people and a key holding people:read",
    },
  }),
  Candidate: obj({
    id: { type: "string", description: "Salesforce Contact id" },
    created_at: { type: ["string", "null"], format: "date-time" },
    city: strOrNull,
    district: { type: ["string", "null"], description: "CBS district (מחוז)" },
    sub_district: { type: ["string", "null"], description: "CBS sub-district (נפה)" },
    skills: { type: "array", items: str, description: "Skill names" },
    has_cv: bool,
    fast_apply: bool,
    applications: int,
    first_application_at: { type: ["string", "null"], format: "date-time" },
    last_application_at: { type: ["string", "null"], format: "date-time" },
    name: { type: ["string", "null"], description: "Only with include=people and people:read" },
    email: { type: ["string", "null"], description: "Only with include=people and people:read" },
    phone: { type: ["string", "null"], description: "Only with include=people and people:read" },
  }),
  SiteFeedJob: obj({
    id: { type: "string", description: "The site job key" },
    case_id: str,
    case_number: strOrNull,
    title: strOrNull,
    company: strOrNull,
    description_html: strOrNull,
    city: strOrNull,
    city_symbol: { type: ["integer", "null"] },
    job_scope: { type: "array", items: str },
    skill_ids: { type: "array", items: str },
    hot: bool,
    sponsored: bool,
    self_apply: bool,
    published_at: strOrNull,
    updated_at: strOrNull,
  }),
};

const scopeParam: ParamSpec = {
  name: "scope",
  in: "query",
  schema: { type: "string", enum: ["paid", "all"], default: "paid" },
  description: "paid (בתשלום בלבד) או all",
  defaultLabel: "paid",
};

const limitParam: ParamSpec = {
  name: "limit",
  in: "query",
  schema: { type: "integer", minimum: 1, maximum: API_LIMITS.maxPageSize, default: API_LIMITS.defaultPageSize },
  description: `1–${API_LIMITS.maxPageSize}`,
  defaultLabel: String(API_LIMITS.defaultPageSize),
};

const pageParam: ParamSpec = {
  name: "page",
  in: "query",
  schema: { type: "integer", minimum: 1, maximum: API_LIMITS.maxPage, default: 1 },
  description: `1–${API_LIMITS.maxPage}`,
  defaultLabel: "1",
};

const dayParam = (name: string, description: string, defaultLabel?: string): ParamSpec => ({
  name,
  in: "query",
  schema: { type: "string", format: "date" },
  description,
  ...(defaultLabel ? { defaultLabel } : {}),
});

const includeParam: ParamSpec = {
  name: "include",
  in: "query",
  schema: { type: "string", enum: ["people"] },
  description: "people: גם שם, מייל וטלפון. דורש מפתח עם people:read; נרשם ביומן ונספר במכסת הייצוא היומית",
};

const listOf = (schema: string) => obj({ data: { type: "array", items: ref(schema) }, page: int, limit: int, total: int, has_more: bool });

export const ENDPOINTS: EndpointSpec[] = [
  {
    method: "GET",
    path: "/api/v1/ping",
    auth: "any",
    summary: "בדיקת חיבור",
    description: "כל מפתח תקף. מחזיר את שם המערכת, הגרסה, השעה, ושם המפתח וההרשאות שלו. כך מערכת אחרת בודקת שהמפתח שקיבלה עובד.",
    params: [],
    response: obj(
      {
        app: { type: "string", enum: ["admin", "crm", "site"] },
        version: str,
        time: { type: "string", format: "date-time" },
        key: obj({ name: str, scopes: { type: "array", items: str } }),
      },
      { required: ["app", "version", "time", "key"] },
    ),
  },
  {
    method: "GET",
    path: "/api/v1/openapi.json",
    auth: "public",
    summary: "מסמך OpenAPI 3.1",
    description: "תיאור מכונה של ה-API הזה, בלי אימות (אין בו נתונים). נוצר מאותו מקור כמו דף התיעוד.",
    params: [],
    response: { type: "object" },
  },
  {
    method: "GET",
    path: "/api/v1/jobs",
    auth: "jobs:read",
    summary: "רשימת משרות",
    description: "משרות, מהחדשה לישנה.",
    params: [
      {
        name: "status",
        in: "query",
        schema: { type: "string", enum: ["active", "all"], default: "active" },
        description: "active (באוויר באתר) או all",
        defaultLabel: "active",
      },
      scopeParam,
      { name: "updated_since", in: "query", schema: { type: "string", format: "date-time" }, description: "תאריך ושעה ב-ISO 8601: רק משרות שהשתנו מאז" },
      limitParam,
      pageParam,
    ],
    response: listOf("Job"),
  },
  {
    method: "GET",
    path: "/api/v1/jobs/{id}",
    auth: "jobs:read",
    summary: "משרה אחת",
    description:
      "משרה אחת לפי מזהה Salesforce או לפי המזהה בכתובת המשרה באתר (24 תווים), עם ספירת ההגשות לפי סטטוס והחשיפה באתר ב-30 הימים האחרונים.",
    params: [{ name: "id", in: "path", schema: str, description: "מזהה Salesforce או מזהה המשרה באתר (24 תווים הקסדצימליים)" }],
    response: obj({
      data: {
        allOf: [
          ref("Job"),
          obj({
            applications: obj({ total: int, paid: int, by_status: { type: "object", additionalProperties: int } }),
            site_last_30_days: obj({ from: str, to: str, job_opens: int, apply_clicks: int, apply_confirmations: int, applications_registered: int, applications_guest: int, page_views: int }),
          }),
        ],
      },
    }),
  },
  {
    method: "GET",
    path: "/api/v1/site/jobs",
    auth: "site-feed:read",
    summary: "הפיד של האתר החדש",
    description:
      "כל המשרות הפעילות באתר, עם מה שדף משרה ציבורי מציג (כותרת, חברה, תיאור, עיר, היקף, כישורים, משרה חמה ובתשלום). בלי פרטי קשר של מעסיקים ובלי הגשות. התשובה נשמרת במטמון לשתי דקות.",
    params: [],
    response: obj({ data: { type: "array", items: ref("SiteFeedJob") }, total: int, generated_at: { type: "string", format: "date-time" } }),
  },
  {
    method: "GET",
    path: "/api/v1/metrics",
    auth: "metrics:read",
    heavy: true,
    summary: "מדדים מצטברים",
    description: "המדדים של לשונית המועמדים בדשבורד, וסיכום התנועה באתר, לטווח ימים (שעון ישראל).",
    params: [
      {
        name: "from",
        in: "query",
        schema: { type: "string", format: "date" },
        description: `YYYY-MM-DD, כולל. הטווח עד ${API_LIMITS.maxRangeDays} ימים`,
        defaultLabel: "29 ימים לפני to",
      },
      { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "YYYY-MM-DD, כולל", defaultLabel: "היום" },
      scopeParam,
      {
        name: "basis",
        in: "query",
        schema: { type: "string", enum: ["application", "event"], default: "application" },
        description: "application (ההגשות שנוצרו בטווח ומה קרה איתן) או event (כל מה שקרה בטווח)",
        defaultLabel: "application",
      },
    ],
    response: obj({
      range: { type: "object" },
      jobs: obj({ new: int, active: int }),
      applications: { type: "object", additionalProperties: int },
      timing: { type: "object" },
      reject_reasons: { type: "array", items: obj({ reason: str, count: int }) },
      candidate_reject_reasons: { type: "array", items: obj({ reason: str, count: int }) },
      site: { type: "object" },
      data_freshness: obj({ salesforce_synced_at: { type: ["string", "null"], format: "date-time" } }),
    }),
  },
  {
    method: "GET",
    path: "/api/v1/metrics/applications",
    auth: "metrics:read",
    heavy: true,
    summary: "הגשות לפי יום ולפי משרה",
    description:
      "מספר ההגשות שנוצרו בטווח ימים (שעון ישראל), מקובצות לפי יום, לפי משרה או לפי משרה ויום. ספירות בלבד, בלי אנשים: כך משייכים הגשות למשרות עם מפתח של מדדים.",
    params: [
      dayParam("from", `YYYY-MM-DD, כולל. הטווח עד ${API_LIMITS.maxRangeDays} ימים`, "29 ימים לפני to"),
      dayParam("to", "YYYY-MM-DD, כולל", "היום"),
      scopeParam,
      {
        name: "by",
        in: "query",
        schema: { type: "string", enum: ["day", "job", "job_day"], default: "job_day" },
        description: "day (יום), job (משרה) או job_day (משרה ויום)",
        defaultLabel: "job_day",
      },
    ],
    response: obj({
      range: obj({ from: str, to: str, scope: str, by: str }),
      total: int,
      rows: {
        type: "array",
        items: obj({ day: { type: "string", format: "date" }, job_id: strOrNull, job_title: strOrNull, company: strOrNull, applications: int, paid: int }),
      },
    }),
  },
  {
    method: "GET",
    path: "/api/v1/metrics/application-sources",
    auth: "metrics:read",
    heavy: true,
    summary: "הגשות מהאתר לפי מקור, עד ההשמה",
    description:
      "הגשות מהאתר שנוצרו בטווח ימים (שעון ישראל, החל מ-9.11.2026), לפי ערוץ, מקור/מדיום, קמפיין, מכשיר או סוג מועמד (רשום / מזדמן), עם השלבים שהגיעו אליהם: בקשת קו\"ח, שליחה למעסיק, תגובה, ראיון, השמה. המקור מ-Google Analytics, לכל הגשה לפי אותה משרה, סוג ודקה; group = null להגשות בלי אירוע מתאים. ספירות בלבד.",
    params: [
      dayParam("from", `YYYY-MM-DD, כולל. הטווח עד ${API_LIMITS.maxRangeDays} ימים`, "29 ימים לפני to"),
      dayParam("to", "YYYY-MM-DD, כולל", "היום"),
      scopeParam,
      {
        name: "by",
        in: "query",
        schema: { type: "string", enum: ["channel", "source", "campaign", "device", "type"], default: "channel" },
        description: "channel (ערוץ), source (מקור / מדיום), campaign (קמפיין), device (מכשיר) או type (רשום / מזדמן)",
        defaultLabel: "channel",
      },
    ],
    response: obj({
      range: obj({ from: str, to: str, scope: str, by: str, measured_since: { type: "string", format: "date" } }),
      total: int,
      matched: { type: "integer", description: "Applications that GA matched to a source" },
      rows: {
        type: "array",
        items: obj({
          group: strOrNull,
          applications: int,
          requested_cv: int,
          cv_received: int,
          sent_to_employer: int,
          employer_responded: int,
          interviews: int,
          accepted: int,
          ambiguous: int,
        }),
      },
    }),
  },
  {
    method: "GET",
    path: "/api/v1/applications",
    auth: "records:read",
    summary: "הגשות, אחת לכל שורה",
    description:
      "הגשות למשרות (כולל השמות), מהחדשה לישנה: המשרה, החברה, מזהה המועמד, הסטטוס הנוכחי ותאריכים. בלי שם ופרטי קשר של המועמד, אלא עם include=people ומפתח שיש לו people:read.",
    params: [
      dayParam("from", "YYYY-MM-DD: נוצרו מהיום הזה (שעון ישראל)"),
      dayParam("to", "YYYY-MM-DD: נוצרו עד היום הזה, כולל"),
      { name: "job_id", in: "query", schema: str, description: "רק ההגשות למשרה הזו (מזהה Salesforce)" },
      { name: "candidate_id", in: "query", schema: str, description: "רק ההגשות של המועמד הזה (מזהה Contact)" },
      { name: "status", in: "query", schema: str, description: "סטטוס נוכחי, בעברית כמו ב-Salesforce (למשל התקבל)" },
      scopeParam,
      { name: "fast", in: "query", schema: { type: "string", enum: ["fast", "regular"] }, description: "fast: רק הגשה מהירה; regular: רק הגשות רגילות" },
      includeParam,
      limitParam,
      pageParam,
    ],
    response: listOf("Application"),
  },
  {
    method: "GET",
    path: "/api/v1/applications/{id}",
    auth: "records:read",
    summary: "הגשה אחת עם היסטוריית הסטטוסים",
    description: "הגשה אחת לפי מזהה Salesforce, עם כל שינויי הסטטוס שלה (מתי, מאיזה ולאיזה). פרטי המועמד רק עם include=people ו-people:read.",
    params: [{ name: "id", in: "path", schema: str, description: "מזהה Salesforce של ההגשה" }, includeParam],
    response: obj({
      data: {
        allOf: [ref("Application"), obj({ status_history: { type: "array", items: obj({ at: { type: "string", format: "date-time" }, from: strOrNull, to: strOrNull }) } })],
      },
    }),
  },
  {
    method: "GET",
    path: "/api/v1/candidates",
    auth: "records:read",
    summary: "מועמדים, אחד לכל שורה",
    description:
      "מועמדים (Contacts), מהחדש לישן: מתי נרשמו, מקום (מחוז ונפה של הלמ\"ס), כישורים, האם יש קו\"ח, הגשה מהירה, ומספר ההגשות. בלי שם ופרטי קשר, אלא עם include=people ומפתח שיש לו people:read. לעולם לא הקבצים עצמם.",
    params: [
      dayParam("from", "YYYY-MM-DD: נוצרו מהיום הזה"),
      dayParam("to", "YYYY-MM-DD: נוצרו עד היום הזה, כולל"),
      { name: "area", in: "query", schema: str, description: "מחוז הלמ\"ס: 1–7, או unknown" },
      { name: "napa", in: "query", schema: str, description: "קוד נפה של הלמ\"ס, למשל 51 תל אביב" },
      { name: "skill", in: "query", schema: str, description: "שם כישור" },
      { name: "cv", in: "query", schema: { type: "string", enum: ["yes", "no"] }, description: "יש קו\"ח או אין" },
      { name: "fast", in: "query", schema: { type: "string", enum: ["yes", "no"] }, description: "נכנסו בהגשה מהירה או לא" },
      { name: "applied", in: "query", schema: { type: "string", enum: ["yes", "no"] }, description: "הגישו למשרה או לא" },
      includeParam,
      limitParam,
      pageParam,
    ],
    response: listOf("Candidate"),
  },
  {
    method: "GET",
    path: "/api/v1/staff/monthly",
    auth: "staff:read",
    internal: true,
    summary: "שעות ומשימות של העובדים בחודש",
    description:
      "לכל עובד שמקושר למאנדיי או ל-Salesforce: שעות ומשימות שבוצעו בלוח מאנדיי, ומשימות Salesforce שבבעלותו (מתוכן מיילים ושיחות). נתוני עובדים: המפתח צריך staff:read, ומי שהנפיק אותו צריך להיות מנהל עובדים בזמן הקריאה.",
    params: [{
        name: "month",
        in: "query",
        schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
        description: "YYYY-MM, שעון ישראל",
        defaultLabel: "החודש הנוכחי",
      }],
    response: obj({
      month: str,
      employees: {
        type: "array",
        items: obj({
          name: strOrNull,
          email: str,
          hours: { type: ["number", "null"] },
          monday_tasks: { type: ["integer", "null"] },
          salesforce_tasks: { type: ["integer", "null"] },
          salesforce_emails: { type: ["integer", "null"] },
          salesforce_calls: { type: ["integer", "null"] },
          total_tasks: int,
          timesheet_hours: { type: "number", description: "Hours in the employee's timesheet that month (self report, sheet or reconstruction; never the demo)" },
          timesheet_reconstructed: { type: "boolean" },
          cases_opened: {
            type: ["array", "null"],
            description: "Cases opened in the month whose current owner is the employee, by record type",
            items: obj({ case_type: str, record_type: strOrNull, count: int }),
          },
        }),
      },
    }),
  },
  {
    method: "GET",
    path: "/api/v1/staff/employee",
    auth: "staff:read",
    internal: true,
    summary: "עובד אחד: חודש אחרי חודש, ומשימות החודש",
    description:
      "עובד אחד לפי המייל שלו במערכת: סיכום לכל חודש; משימות מאנדיי (לוח, תאריך ביצוע, מתי נכנסה ל-Done, שעות); ומשימות Salesforce לפי סוג המקרה. בלי נושאי המשימות של Salesforce, שעשויים להכיל שמות מועמדים.",
    params: [
      { name: "email", in: "query", schema: { type: "string" }, description: "המייל של העובד במערכת (חובה)" },
      { ...{
        name: "month",
        in: "query",
        schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
        description: "YYYY-MM, שעון ישראל",
        defaultLabel: "החודש הנוכחי",
      }, defaultLabel: "החודש האחרון שיש בו משימות" },
    ],
    response: obj({
      employee: obj({ name: strOrNull, email: str }),
      month: str,
      by_month: { type: "array", items: { type: "object" } },
      monday: { type: "object" },
      salesforce: { type: ["object", "null"] },
    }),
  },
  {
    method: "GET",
    path: "/api/v1/staff/timesheet",
    auth: "staff:read",
    internal: true,
    summary: "דוח השעות של עובד בחודש, והיסטוריית העריכות שלו",
    description:
      "עובד אחד לפי המייל שלו במערכת: חלונות העבודה של החודש כפי שהם נספרים (לכל יום, דיווח עצמי מ-/timesheet גובר על גיליון, קובץ או שחזור, ואלה על הדמו), עם המקור (self, sheet, api, manual, demo); ויומן העריכות של מה שהעובד הזין בעצמו: מתי, מי, ואיך נראה הטווח לפני ואחרי. שעות בלבד, בלי ההערות (טקסט חופשי שעשוי להכיל שמות מועמדים).",
    params: [
      { name: "email", in: "query", schema: { type: "string" }, description: "המייל של העובד במערכת (חובה)" },
      {
        name: "month",
        in: "query",
        schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
        description: "YYYY-MM, שעון ישראל",
        defaultLabel: "החודש הנוכחי",
      },
    ],
    response: obj({
      employee: obj({ name: strOrNull, email: str }),
      month: str,
      hours: { type: "number" },
      reconstructed: { type: "boolean" },
      windows: {
        type: "array",
        items: obj({ work_date: str, from: str, to: str, start: str, end: str, hours: { type: "number" }, source: str, reconstructed: { type: "boolean" } }),
      },
      self_edits: {
        type: "array",
        description: "Every add, change and delete the employee made on /timesheet for days of the month, newest first",
        items: obj({ at: str, action: str, by: str, before: { type: ["object", "null"] }, after: { type: ["object", "null"] } }),
      },
    }),
  },
];

export const endpointFor = (path: string): EndpointSpec => {
  const e = ENDPOINTS.find((x) => x.path === path);
  if (!e) throw new Error(`No endpoint ${path} in spec.ts`);
  return e;
};

/** Every error the API returns, as `{ "error": { "code", "message" } }`. */
export const API_ERRORS: { status: number; codes: string[]; meaning: string }[] = [
  { status: 400, codes: ["token_in_url", "invalid_parameter", "invalid_id", "range_too_long"], meaning: "מפתח שנשלח בכתובת, או פרמטר לא תקין" },
  { status: 401, codes: ["unauthorized"], meaning: "חסר מפתח, או שהוא שגוי, בוטל או פג תוקפו" },
  { status: 403, codes: ["insufficient_scope"], meaning: "המפתח תקף, אבל אין לו את ההרשאה שהנתיב דורש" },
  { status: 404, codes: ["not_found"], meaning: "הרשומה לא נמצאה" },
  { status: 405, codes: ["—"], meaning: "שיטה שאינה GET" },
  { status: 429, codes: ["rate_limited", "locked_out", "export_limit"], meaning: "חריגה מהמגבלות, חסימה אחרי ניסיונות כושלים, או מכסת הייצוא היומית של פרטים אישיים. עם Retry-After" },
  { status: 500, codes: ["internal_error"], meaning: "תקלה בשרת" },
];

const ERROR_STATUS_TEXT: Record<number, string> = {
  400: "Invalid parameter, or a key in the URL (token_in_url)",
  401: "Missing, wrong, revoked or expired key (unauthorized)",
  403: "The key lacks the required scope (insufficient_scope)",
  404: "Not found (not_found)",
  429: "Rate limited or locked out; see Retry-After",
  500: "Server error (internal_error)",
};

/** The OpenAPI 3.1 document served at /api/v1/openapi.json. */
export function openApiDocument(version: string): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS.filter((x) => !x.internal)) {
    const keyed = e.auth !== "public";
    const errors = [
      ...(keyed || e.params.length ? [400] : []),
      ...(keyed ? [401] : []),
      ...(keyed && e.auth !== "any" ? [403] : []),
      ...(e.path.includes("{") ? [404] : []),
      429,
      500,
    ];
    const responses: Record<string, unknown> = { 200: { description: "OK", content: { "application/json": { schema: e.response } } } };
    for (const status of errors) responses[status] = { description: ERROR_STATUS_TEXT[status], content: { "application/json": { schema: ref("Error") } } };
    paths[e.path] = {
      ...paths[e.path],
      [e.method.toLowerCase()]: {
        summary: e.summary,
        description: e.description,
        // Scopes of an http bearer scheme aren't standard OpenAPI; the required one is named here.
        ...(keyed ? { security: [{ bearer: [] }], "x-required-scope": e.auth === "any" ? null : e.auth } : { security: [] }),
        parameters: e.params.map((p) => ({ name: p.name, in: p.in, required: p.in === "path", description: p.description, schema: p.schema })),
        responses,
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: `SKEELZ Connect — ${APP}`,
      version,
      description:
        "The admin app's part of SKEELZ Connect. Keys are issued at /admin/api and sent only as `Authorization: Bearer <key>`. " +
        "Jobs, statuses, ids and aggregates; candidate names, emails and phones only with include=people on a key holding people:read " +
        "(logged and counted against the issuer's daily export budget). Never files.",
    },
    servers: [{ url: "/" }],
    "x-scopes": Object.fromEntries(API_SCOPES.filter((s) => !STAFF_SCOPES.includes(s.scope)).map((s) => [s.scope, s.label])),
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: `A key ${KEY_PREFIX}… issued at /admin/api` } },
      schemas: SCHEMAS,
    },
    paths,
  };
}
