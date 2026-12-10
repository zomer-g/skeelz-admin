import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  primaryKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type { Role } from "@/lib/auth/roles";
import type { SchemaReport } from "@/lib/sf/schema-report";

const ts = (name: string) => timestamp(name, { withTimezone: true });

/* ------------------------------------------------------------------ access */

/** People allowed into the platform. Emails are stored lowercased. */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    // Google subject from the xhostd token; bound on first sign-in.
    sub: text("sub").unique(),
    name: text("name"),
    picture: text("picture"),
    role: text("role").$type<Role>().notNull().default("viewer"),
    /**
     * מנהל עובדים: may see staff data (hours, activity per employee). Separate from the role on
     * purpose: admin does not include it, and only a staff manager can grant it (docs/staff.md).
     */
    staffManager: boolean("staff_manager").notNull().default(false),
    /** The person's Salesforce User, so their logged activity can be told apart. One site user per Salesforce user. */
    sfUserId: text("sf_user_id").unique(),
    /** The person's monday.com user id, whose tasks are their logged hours (docs/staff.md). Set by a staff manager. */
    mondayUserId: text("monday_user_id").unique(),
    active: boolean("active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastLoginAt: ts("last_login_at"),
  },
  (t) => [check("users_role_check", sql`${t.role} in ('viewer', 'editor', 'admin')`)],
);

/**
 * Staff data (docs/staff.md): one employee's done task with its hours, from monday.com. Read only by
 * src/lib/staff/ behind requireStaffManager / pageAuthStaff — never by the dashboard, MCP or the API.
 * Replaced whole on every sync; only tasks of a linked employee are kept.
 */
export const staffWorkItems = pgTable(
  "staff_work_items",
  {
    /** "<source>:<external id>:<user id>": a task shared by two linked employees is a row each. */
    id: text("id").primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    userId: uuid("user_id").notNull(),
    /** Where the task came from: the monday board (id and name). */
    boardId: text("board_id"),
    boardName: text("board_name"),
    title: text("title"),
    url: text("url"),
    /** תאריך ביצוע, YYYY-MM-DD; null when the task was closed without one. */
    doneOn: date("done_on", { mode: "string" }),
    /** null when the task was closed without hours. */
    hours: numeric("hours", { precision: 6, scale: 2, mode: "number" }),
    /** When the task entered Done (the status column's changed_at). */
    doneAt: ts("done_at"),
    notes: text("notes"),
    /** Assigned to more than this one person in the source. */
    shared: boolean("shared").notNull().default(false),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [index("staff_work_items_user_idx").on(t.userId, t.doneOn)],
);

/**
 * Staff data (docs/staff.md): one employee's work window from a timesheet, from-hour to-hour on an
 * Israel day. `source`: 'demo' (a fictitious timesheet built from the employee's own Salesforce
 * tasks), 'sheet' (a real file loaded on /staff/windows), 'api', 'manual', or 'self' (the employee's own
 * report on /timesheet). Read by src/lib/staff/timesheet.ts and data.ts behind requireStaffManager /
 * pageAuthStaff, and — the employee's own 'self' rows only — by src/lib/staff/self.ts.
 */
export const staffTimeEntries = pgTable(
  "staff_time_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The Israel day the window belongs to. */
    workDate: date("work_date", { mode: "string" }).notNull(),
    startAt: ts("start_at").notNull(),
    endAt: ts("end_at").notNull(),
    source: text("source").notNull(),
    note: text("note"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("staff_time_entries_user_start_idx").on(t.userId, t.startAt),
    check("staff_time_entries_source_check", sql`${t.source} in ('demo', 'sheet', 'api', 'manual', 'self')`),
    check("staff_time_entries_order_check", sql`${t.endAt} > ${t.startAt}`),
  ],
);

/**
 * Staff data (docs/staff.md, "דיווח שעות עצמי"): every change to an employee's own timesheet rows
 * (source 'self'): who, when, and the row before and after. Append-only in the database (a trigger,
 * migration 0035: no UPDATE, DELETE or TRUNCATE). No foreign keys, so removing a user or a row never
 * touches the history. Read by the employee (their own, src/lib/staff/self.ts) and by staff managers
 * (src/lib/staff/timesheet.ts).
 */
/**
 * The start/stop button of /timesheet (docs/staff.md, "דיווח שעות עצמי"): a clock an employee started and has
 * not stopped yet, at most one each. Stopping turns it into ordinary `self` rows of staff_time_entries (split at
 * Israel midnight, each logged as created) and removes it; cancelling removes it. Never read by /staff.
 */
export const staffTimeClock = pgTable("staff_time_clock", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  startedAt: ts("started_at").notNull(),
});

/**
 * "שליחה לנייד" (docs/entities.md, "כפתור התקשרות"): a number a user sent from the desktop to their own
 * phone, waiting for the app on that phone to pick it up. One per user, taken (deleted) on pickup and
 * gone after CALL_REQUEST_SECONDS (src/lib/call-requests.ts); never shown to anyone else.
 */
export const callRequests = pgTable("call_requests", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  phone: text("phone").notNull(),
  label: text("label"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const staffTimeEntryLog = pgTable(
  "staff_time_entry_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: ts("at").notNull().defaultNow(),
    /** The employee whose timesheet changed. */
    userId: uuid("user_id").notNull(),
    /** Who made the change (today always the employee themself). */
    actorId: uuid("actor_id").notNull(),
    actorEmail: text("actor_email").notNull(),
    /** created | updated | deleted */
    action: text("action").notNull(),
    entryId: bigint("entry_id", { mode: "number" }).notNull(),
    workDate: date("work_date", { mode: "string" }).notNull(),
    /** The row before the change (null when created): { workDate, from, to, note }, Israel wall time. */
    before: jsonb("before").$type<SelfEntrySnapshot | null>(),
    /** The row after the change (null when deleted). */
    after: jsonb("after").$type<SelfEntrySnapshot | null>(),
  },
  (t) => [
    index("staff_time_entry_log_user_idx").on(t.userId, t.at),
    check("staff_time_entry_log_action_check", sql`${t.action} in ('created', 'updated', 'deleted')`),
  ],
);

/** One self-reported period as the edit log keeps it: Israel day and wall-clock times, so it reads as entered. */
export interface SelfEntrySnapshot {
  workDate: string;
  from: string;
  to: string;
  note: string | null;
}

/**
 * Google Sheets the timesheets are pulled from (docs/staff.md, "משיכה מגוגל שיטס"): a tab per employee,
 * read every few minutes by the worker. `lastHash` skips rewriting when nothing changed.
 */
export const staffSheetSources = pgTable("staff_sheet_sources", {
  spreadsheetId: text("spreadsheet_id").primaryKey(),
  title: text("title"),
  addedBy: text("added_by").notNull(),
  addedAt: ts("added_at").notNull().defaultNow(),
  lastSyncedAt: ts("last_synced_at"),
  lastError: text("last_error"),
  lastHash: text("last_hash"),
  /** Per tab: the employee it was matched to and how many windows, or why it was skipped. Never hours. */
  lastResult: jsonb("last_result").$type<SheetTabResult[]>(),
});

export interface SheetTabResult {
  tab: string;
  employee: string | null;
  windows: number;
  days: number;
  error: string | null;
}

/** When each staff source last synced. Kept apart from sync_runs / sync_state, which admins and MCP read. */
export const staffSourceState = pgTable("staff_source_state", {
  source: text("source").primaryKey(),
  lastStartedAt: ts("last_started_at"),
  lastSuccessAt: ts("last_success_at"),
  lastError: text("last_error"),
  items: integer("items"),
});

/** An admin's invitation, redeemed when that email first signs in. */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    role: text("role").$type<Role>().notNull(),
    invitedBy: text("invited_by").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [
    check("invites_role_check", sql`${t.role} in ('viewer', 'editor', 'admin')`),
    uniqueIndex("invites_open_email_idx").on(t.email).where(sql`accepted_at is null and revoked_at is null`),
  ],
);

/** Extra candidate files an admin let one user open on one Israel day, on top of the daily limit (lib/security/files.ts). */
export const fileQuotaGrants = pgTable(
  "file_quota_grants",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userEmail: text("user_email").notNull(),
    day: date("day").notNull(),
    extra: integer("extra").notNull(),
    grantedBy: text("granted_by").notNull(),
    grantedAt: ts("granted_at").notNull().defaultNow(),
  },
  (t) => [index("file_quota_grants_user_day_idx").on(t.userEmail, t.day)],
);

/**
 * An admin let a user hand over another batch of people's contact details today (the copy
 * buttons on /candidates and /cvs, and the MCP tools that list people) — lib/security/exports.ts.
 */
export const exportQuotaGrants = pgTable(
  "export_quota_grants",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userEmail: text("user_email").notNull(),
    day: date("day").notNull(),
    extra: integer("extra").notNull(),
    grantedBy: text("granted_by").notNull(),
    grantedAt: ts("granted_at").notNull().defaultNow(),
  },
  (t) => [index("export_quota_grants_user_day_idx").on(t.userEmail, t.day)],
);

/**
 * Alerts for the admins: a user opened many candidate files today, or reached the day's limit and
 * waits for more. One per kind, user, day and threshold; handled when an admin acts on it.
 */
export const securityAlerts = pgTable(
  "security_alerts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    userEmail: text("user_email").notNull(),
    day: date("day").notNull(),
    threshold: integer("threshold").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    handledAt: ts("handled_at"),
    handledBy: text("handled_by"),
  },
  (t) => [uniqueIndex("security_alerts_once_idx").on(t.kind, t.userEmail, t.day, t.threshold)],
);

/** An admin confirmed a user's access and role, as the monthly review requires (lib/security/reviews.ts). */
export const accessReviews = pgTable(
  "access_reviews",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id").notNull(),
    role: text("role").notNull(),
    /** The staff-manager flag as it was confirmed; a change since makes the review due again. */
    staffManager: boolean("staff_manager").notNull().default(false),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: ts("reviewed_at").notNull().defaultNow(),
    /** Until when this confirmation holds (lib/security/reviews.ts); null on rows from before, read as reviewed_at + 60 days. */
    validUntil: ts("valid_until"),
  },
  (t) => [index("access_reviews_user_idx").on(t.userId, t.reviewedAt)],
);

/** Sign-ins that were refused, so an admin can approve them with one click. */
export const accessRequests = pgTable("access_requests", {
  email: text("email").primaryKey(),
  name: text("name"),
  attempts: integer("attempts").notNull().default(1),
  firstAt: ts("first_at").notNull().defaultNow(),
  lastAt: ts("last_at").notNull().defaultNow(),
});

/** Sign-ins, permission changes and manual operations. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: ts("at").notNull().defaultNow(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target"),
    details: jsonb("details"),
  },
  (t) => [
    index("audit_log_at_idx").on(t.at),
    index("audit_log_actor_at_idx").on(t.actor, t.at),
    // Who opened each candidate file: read per file on /cvs and /cvs/[documentId].
    index("audit_log_file_idx")
      .on(sql`(${t.details}->>'documentId')`, t.at)
      .where(sql`${t.action} IN ('candidate.file_opened', 'candidate.file_rate_limited')`),
    // "Who saw person X": a record id or address inside the details (records.shown ids, file
    // opens, people handed over), and a screen path that starts with it (/admin/audit?subject=).
    index("audit_log_details_idx").using("gin", sql`${t.details} jsonb_path_ops`),
    // On the first 1,000 characters: a btree entry has a size limit, and a target (a path with its
    // filters) is unbounded. audit-search.ts queries the same expression.
    index("audit_log_target_idx").on(sql`left(${t.target}, 1000) text_pattern_ops`),
  ],
);

/* -------------------------------------------------------------- salesforce */

/*
 * Mirror tables. Each keeps the columns the dashboard filters and joins on as
 * typed columns, and the full record as `data` so a new metric never needs a
 * schema change first. Ids are Salesforce's 18-character ids.
 */
const sfId = (name: string) => varchar(name, { length: 18 });
const syncedAt = () => ts("synced_at").notNull().defaultNow();

export const sfRecordType = pgTable("sf_record_type", {
  id: sfId("id").primaryKey(),
  sobjectType: text("sobject_type").notNull(),
  developerName: text("developer_name").notNull(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull(),
  systemModstamp: ts("system_modstamp").notNull(),
  syncedAt: syncedAt(),
});

/**
 * Picklist values (API value → label) as each synced object's describe returned them on its last sync.
 * Read for labels the screens show, e.g. Case.Field21__c (lib/metrics/reject-reasons.ts). Only what the
 * describe lists: values no longer in the picklist are absent.
 */
export const sfPicklistValue = pgTable(
  "sf_picklist_value",
  {
    object: text("object").notNull(),
    field: text("field").notNull(),
    value: text("value").notNull(),
    label: text("label").notNull(),
    active: boolean("active").notNull(),
    syncedAt: syncedAt(),
  },
  (t) => [primaryKey({ columns: [t.object, t.field, t.value] })],
);

export const sfUser = pgTable("sf_user", {
  id: sfId("id").primaryKey(),
  name: text("name"),
  email: text("email"),
  isActive: boolean("is_active").notNull(),
  systemModstamp: ts("system_modstamp").notNull(),
  syncedAt: syncedAt(),
});

export const sfAccount = pgTable("sf_account", {
  id: sfId("id").primaryKey(),
  name: text("name"),
  createdDate: ts("created_date"),
  systemModstamp: ts("system_modstamp").notNull(),
  isDeleted: boolean("is_deleted").notNull().default(false),
  data: jsonb("data").notNull(),
  syncedAt: syncedAt(),
});

export const sfContact = pgTable(
  "sf_contact",
  {
    id: sfId("id").primaryKey(),
    accountId: sfId("account_id"),
    name: text("name"),
    email: text("email"),
    createdDate: ts("created_date"),
    systemModstamp: ts("system_modstamp").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
    data: jsonb("data").notNull(),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_contact_email_idx").on(t.email)],
);

export const sfCase = pgTable(
  "sf_case",
  {
    id: sfId("id").primaryKey(),
    recordTypeId: sfId("record_type_id"),
    status: text("status"),
    parentId: sfId("parent_id"),
    contactId: sfId("contact_id"),
    accountId: sfId("account_id"),
    ownerId: sfId("owner_id"),
    // The public site's job id: a Position's own, or for an application the job it applied to.
    siteJobKey: varchar("site_job_key", { length: 24 }),
    createdDate: ts("created_date"),
    closedDate: ts("closed_date"),
    systemModstamp: ts("system_modstamp").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
    data: jsonb("data").notNull(),
    syncedAt: syncedAt(),
  },
  (t) => [
    index("sf_case_record_type_created_idx").on(t.recordTypeId, t.createdDate),
    index("sf_case_parent_idx").on(t.parentId),
    index("sf_case_contact_idx").on(t.contactId),
    index("sf_case_status_idx").on(t.status),
    index("sf_case_site_job_key_idx").on(t.siteJobKey),
  ],
);

export const sfCaseHistory = pgTable(
  "sf_case_history",
  {
    id: sfId("id").primaryKey(),
    caseId: sfId("case_id").notNull(),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    dataType: text("data_type"),
    createdDate: ts("created_date").notNull(),
    createdById: sfId("created_by_id"),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_case_history_case_field_idx").on(t.caseId, t.field, t.createdDate)],
);

/** History of the employer pipeline field on Accounts (`acount_status__c`, "סטטוס מעסיק"). */
export const sfAccountHistory = pgTable(
  "sf_account_history",
  {
    id: sfId("id").primaryKey(),
    accountId: sfId("account_id").notNull(),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    dataType: text("data_type"),
    createdDate: ts("created_date").notNull(),
    createdById: sfId("created_by_id"),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_account_history_account_field_idx").on(t.accountId, t.field, t.createdDate)],
);

/**
 * Where candidate files hang in Salesforce (ContentDocumentLink): one row per file per record it is
 * linked to — a Contact, a CV or application Case, or an email of one. Metadata only: the files
 * themselves are never copied, and open only through the file routes (lib/entities/serve-file.ts).
 */
export const sfFileLink = pgTable(
  "sf_file_link",
  {
    id: sfId("id").primaryKey(),
    documentId: sfId("document_id").notNull(),
    linkedEntityId: sfId("linked_entity_id").notNull(),
    /** "contact" | "case" | "email" */
    entityType: text("entity_type").notNull(),
    title: text("title"),
    extension: text("extension"),
    size: integer("size"),
    versionId: sfId("version_id"),
    documentCreatedAt: ts("document_created_at"),
    systemModstamp: ts("system_modstamp"),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_file_link_document_idx").on(t.documentId), index("sf_file_link_entity_idx").on(t.linkedEntityId)],
);

/**
 * Which topics (lib/cv-topics.ts) each file matches, by Salesforce's full-text index: the topic or
 * group, and the phrases found. Replaced whole on every refresh (lib/sf/sync-topics.ts). Holds ids
 * and phrases only — never text from the files.
 */
export const cvTopics = pgTable(
  "cv_topics",
  {
    documentId: sfId("document_id").notNull(),
    topicId: text("topic_id").notNull(),
    phrases: text("phrases").array().notNull(),
  },
  (t) => [primaryKey({ columns: [t.documentId, t.topicId] }), index("cv_topics_topic_idx").on(t.topicId)],
);

/** Which files the topics were searched in, and under which version of the topic list — so each file is searched once. */
export const cvTopicScans = pgTable("cv_topic_scans", {
  documentId: sfId("document_id").primaryKey(),
  version: text("version").notNull(),
  scannedAt: ts("scanned_at").notNull().defaultNow(),
});

/** Email metadata only — bodies are never copied. */
export const sfEmailMessage = pgTable(
  "sf_email_message",
  {
    id: sfId("id").primaryKey(),
    parentId: sfId("parent_id"),
    incoming: boolean("incoming").notNull(),
    messageDate: ts("message_date"),
    fromAddress: text("from_address"),
    toAddress: text("to_address"),
    ccAddress: text("cc_address"),
    subject: text("subject"),
    createdDate: ts("created_date"),
    systemModstamp: ts("system_modstamp").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_email_message_parent_idx").on(t.parentId, t.messageDate)],
);

export const sfTask = pgTable(
  "sf_task",
  {
    id: sfId("id").primaryKey(),
    whatId: sfId("what_id"),
    whoId: sfId("who_id"),
    taskSubtype: text("task_subtype"),
    type: text("type"),
    subject: text("subject"),
    status: text("status"),
    activityDate: ts("activity_date"),
    completedAt: ts("completed_at"),
    callParty: text("call_party"),
    callAnswered: boolean("call_answered"),
    ownerId: sfId("owner_id"),
    createdDate: ts("created_date"),
    systemModstamp: ts("system_modstamp").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
    data: jsonb("data").notNull(),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_task_what_idx").on(t.whatId, t.createdDate)],
);

export const sfEvent = pgTable(
  "sf_event",
  {
    id: sfId("id").primaryKey(),
    whatId: sfId("what_id"),
    whoId: sfId("who_id"),
    subject: text("subject"),
    type: text("type"),
    startAt: ts("start_at"),
    ownerId: sfId("owner_id"),
    createdDate: ts("created_date"),
    systemModstamp: ts("system_modstamp").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
    data: jsonb("data").notNull(),
    syncedAt: syncedAt(),
  },
  (t) => [index("sf_event_what_idx").on(t.whatId, t.startAt)],
);

/* ------------------------------------------------------------------- sync */

/** Where each object's incremental sync resumes. */
export const syncState = pgTable("sync_state", {
  object: text("object").primaryKey(),
  cursor: ts("cursor"),
  lastStartedAt: ts("last_started_at"),
  lastSuccessAt: ts("last_success_at"),
  lastError: text("last_error"),
  rowCount: integer("row_count"),
});

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    object: text("object").notNull(),
    mode: text("mode").notNull(),
    trigger: text("trigger").notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    upserted: integer("upserted"),
    deleted: integer("deleted"),
    apiUsage: text("api_usage"),
    error: text("error"),
    /** What a run that succeeded reports (Google, SMOOV); `error` is only for a failure. */
    note: text("note"),
  },
  (t) => [index("sync_runs_started_idx").on(t.startedAt)],
);

/** Manual "sync now" requests from the admin screen, picked up by the worker. */
export const syncRequests = pgTable("sync_requests", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  mode: text("mode").notNull(),
  requestedBy: text("requested_by").notNull(),
  requestedAt: ts("requested_at").notNull().defaultNow(),
  pickedAt: ts("picked_at"),
  doneAt: ts("done_at"),
});

/* -------------------------------------------------------- google analytics */

const day = (name: string) => date(name, { mode: "string" });

/** GA4 page views per day and path; site_job_key set for /job/<id> pages. */
export const gaPageDaily = pgTable(
  "ga_page_daily",
  {
    date: day("date").notNull(),
    pagePath: text("page_path").notNull(),
    siteJobKey: varchar("site_job_key", { length: 24 }),
    views: integer("views").notNull(),
    activeUsers: integer("active_users").notNull(),
    sessions: integer("sessions").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.pagePath] }), index("ga_page_daily_job_idx").on(t.siteJobKey, t.date)],
);

/** GA4 events per day, name and path (apply clicks, sign-ups, filters…). */
export const gaEventDaily = pgTable(
  "ga_event_daily",
  {
    date: day("date").notNull(),
    eventName: text("event_name").notNull(),
    pagePath: text("page_path").notNull(),
    siteJobKey: varchar("site_job_key", { length: 24 }),
    eventCount: integer("event_count").notNull(),
    totalUsers: integer("total_users").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.date, t.eventName, t.pagePath] }),
    index("ga_event_daily_event_idx").on(t.eventName, t.date),
    index("ga_event_daily_job_idx").on(t.siteJobKey, t.date),
  ],
);

/** GA4 traffic per day by channel group, source and medium. */
export const gaChannelDaily = pgTable(
  "ga_channel_daily",
  {
    date: day("date").notNull(),
    channelGroup: text("channel_group").notNull(),
    source: text("source").notNull(),
    medium: text("medium").notNull(),
    sessions: integer("sessions").notNull(),
    activeUsers: integer("active_users").notNull(),
    newUsers: integer("new_users").notNull(),
    engagedSessions: integer("engaged_sessions").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.channelGroup, t.source, t.medium] })],
);

/** GA4 sessions per day by UTM campaign, source and medium. */
export const gaCampaignDaily = pgTable(
  "ga_campaign_daily",
  {
    date: day("date").notNull(),
    campaign: text("campaign").notNull(),
    source: text("source").notNull(),
    medium: text("medium").notNull(),
    sessions: integer("sessions").notNull(),
    newUsers: integer("new_users").notNull(),
    engagedSessions: integer("engaged_sessions").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.campaign, t.source, t.medium] }), index("ga_campaign_daily_campaign_idx").on(t.campaign, t.date)],
);

/** Key site events per day by the session's UTM campaign. */
export const gaCampaignEventDaily = pgTable(
  "ga_campaign_event_daily",
  {
    date: day("date").notNull(),
    campaign: text("campaign").notNull(),
    eventName: text("event_name").notNull(),
    eventCount: integer("event_count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.campaign, t.eventName] })],
);

/** Where each campaign's sessions landed; job landing pages carry the job key. */
export const gaCampaignLandingDaily = pgTable(
  "ga_campaign_landing_daily",
  {
    date: day("date").notNull(),
    campaign: text("campaign").notNull(),
    landingPage: text("landing_page").notNull(),
    siteJobKey: varchar("site_job_key", { length: 24 }),
    sessions: integer("sessions").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.campaign, t.landingPage] }), index("ga_campaign_landing_campaign_idx").on(t.campaign)],
);

/**
 * The site's accepted applications (job_application_registered / _guest) per minute, with the
 * session's source and the device — the GA side of matching each Salesforce application to where
 * it came from (src/lib/metrics/attribution.ts). `minute` is the minute's start, in UTC.
 */
export const gaApplicationMinute = pgTable(
  "ga_application_minute",
  {
    minute: ts("minute").notNull(),
    eventName: text("event_name").notNull(),
    pagePath: text("page_path").notNull(),
    siteJobKey: varchar("site_job_key", { length: 24 }),
    source: text("source").notNull(),
    medium: text("medium").notNull(),
    campaign: text("campaign").notNull(),
    channelGroup: text("channel_group").notNull(),
    deviceCategory: text("device_category").notNull(),
    eventCount: integer("event_count").notNull(),
  },
  (t) => [
    primaryKey({ name: "ga_application_minute_pk", columns: [t.minute, t.eventName, t.pagePath, t.source, t.medium, t.campaign, t.channelGroup, t.deviceCategory] }),
    index("ga_application_minute_job_idx").on(t.siteJobKey, t.minute),
  ],
);

/**
 * Where each site application came from: the GA application event matched to it by job, applicant
 * type and minute (src/lib/metrics/attribution.ts). Rebuilt after every GA sync; an application with
 * no row here had no matching event (blocked measurement, or created outside the site).
 */
export const applicationSource = pgTable(
  "application_source",
  {
    caseId: varchar("case_id", { length: 18 }).primaryKey(),
    applicantType: text("applicant_type").notNull(),
    minute: ts("minute").notNull(),
    /** Seconds from the Case's creation to the middle of the GA minute. */
    deltaSeconds: integer("delta_seconds").notNull(),
    source: text("source").notNull(),
    medium: text("medium").notNull(),
    campaign: text("campaign").notNull(),
    channelGroup: text("channel_group").notNull(),
    deviceCategory: text("device_category").notNull(),
    /** Another event with different attributes was just as close: the attributes may belong to it. */
    ambiguous: boolean("ambiguous").notNull(),
    matchedAt: ts("matched_at").notNull().defaultNow(),
  },
  (t) => [index("application_source_channel_idx").on(t.channelGroup)],
);

/**
 * The site's sign-up events per minute (sign_up_first_phase_complete / sign_up_second_phase_complete), with
 * the session's source, for matching each registered candidate's Contact to where they came from
 * (src/lib/metrics/candidate-source.ts). Pulled with the GA sync.
 */
export const gaSignupMinute = pgTable(
  "ga_signup_minute",
  {
    minute: ts("minute").notNull(),
    eventName: text("event_name").notNull(),
    source: text("source").notNull(),
    medium: text("medium").notNull(),
    campaign: text("campaign").notNull(),
    channelGroup: text("channel_group").notNull(),
    deviceCategory: text("device_category").notNull(),
    eventCount: integer("event_count").notNull(),
  },
  (t) => [primaryKey({ name: "ga_signup_minute_pk", columns: [t.minute, t.eventName, t.source, t.medium, t.campaign, t.channelGroup, t.deviceCategory] })],
);

/**
 * Where a registered candidate (a Contact without הגשה מהירה) came from: the GA sign-up event matched to
 * the Contact's creation by minute (src/lib/metrics/candidate-source.ts). Rebuilt after every GA sync.
 * A quick-apply candidate's source is its first application's (application_source), not kept here.
 */
export const candidateSource = pgTable(
  "candidate_source",
  {
    contactId: varchar("contact_id", { length: 18 }).primaryKey(),
    eventName: text("event_name").notNull(),
    minute: ts("minute").notNull(),
    /** Seconds from the Contact's creation to the middle of the GA minute. */
    deltaSeconds: integer("delta_seconds").notNull(),
    source: text("source").notNull(),
    medium: text("medium").notNull(),
    campaign: text("campaign").notNull(),
    channelGroup: text("channel_group").notNull(),
    deviceCategory: text("device_category").notNull(),
    /** Another sign-up with different attributes was just as close: the attributes may belong to it. */
    ambiguous: boolean("ambiguous").notNull(),
    matchedAt: ts("matched_at").notNull().defaultNow(),
  },
  (t) => [index("candidate_source_channel_idx").on(t.channelGroup)],
);

/* -------------------------------------------------------------- campaigns */

/** Editor-maintained details of a campaign, keyed by its UTM campaign name. */
export const campaignSettings = pgTable("campaign_settings", {
  campaignKey: text("campaign_key").primaryKey(),
  label: text("label"),
  smoovCampaignId: integer("smoov_campaign_id"),
  /** Overrides the detected send day (the campaign's busiest day). */
  sendDay: day("send_day"),
  updatedBy: text("updated_by").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Jobs a campaign promoted, linked by an editor. */
export const campaignJobs = pgTable(
  "campaign_jobs",
  {
    campaignKey: text("campaign_key").notNull(),
    jobCaseId: sfId("job_case_id").notNull(),
    linkedBy: text("linked_by").notNull(),
    linkedAt: ts("linked_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaignKey, t.jobCaseId] }), index("campaign_jobs_job_idx").on(t.jobCaseId)],
);

/** Published GTM container versions, one row per version seen. */
export const gtmVersions = pgTable("gtm_versions", {
  versionId: text("version_id").primaryKey(),
  name: text("name"),
  fingerprint: text("fingerprint"),
  tagCount: integer("tag_count").notNull(),
  triggerCount: integer("trigger_count").notNull(),
  variableCount: integer("variable_count").notNull(),
  sendsJobId: boolean("sends_job_id").notNull(),
  firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  data: jsonb("data").notNull(),
});

/* ------------------------------------------------------------------ smoov */

export const smoovLists = pgTable("smoov_lists", {
  id: integer("id").primaryKey(),
  name: text("name"),
  contactsCount: integer("contacts_count"),
  data: jsonb("data").notNull(),
  syncedAt: syncedAt(),
});

/** Campaigns to track — SMOOV's API cannot list them, so admins register ids. */
export const smoovCampaigns = pgTable("smoov_campaigns", {
  id: integer("id").primaryKey(),
  label: text("label").notNull(),
  addedBy: text("added_by").notNull(),
  addedAt: ts("added_at").notNull().defaultNow(),
  active: boolean("active").notNull().default(true),
});

/** Latest aggregated statistics per tracked campaign. */
export const smoovCampaignStats = pgTable("smoov_campaign_stats", {
  campaignId: integer("campaign_id").primaryKey(),
  sentAt: ts("sent_at"),
  sent: integer("sent"),
  opens: integer("opens"),
  clicks: integer("clicks"),
  bounces: integer("bounces"),
  unsubscribes: integer("unsubscribes"),
  data: jsonb("data").notNull(),
  fetchedAt: ts("fetched_at").notNull().defaultNow(),
});

/**
 * What the job-seekers list in SMOOV last received for each address (`src/lib/smoov/push.ts`),
 * so each run sends only new and changed candidates. The address itself (the key) and a hash of
 * what was sent — not the name, phone or place.
 */
export const smoovPushed = pgTable("smoov_pushed", {
  email: text("email").primaryKey(),
  hash: text("hash").notNull(),
  pushedAt: ts("pushed_at").notNull().defaultNow(),
});

/* --------------------------------------------------------------- webhooks */

/** The status each job/application Case had when the webhook last looked, to tell what changed since. */
export const webhookCaseState = pgTable("webhook_case_state", {
  caseId: sfId("case_id").primaryKey(),
  status: text("status"),
  siteStatus: text("site_status"),
  seenAt: ts("seen_at").notNull().defaultNow(),
});

/** Outgoing events, posted by the sync worker with retries (src/lib/api/outbound.ts). */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").primaryKey(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    deliveredAt: ts("delivered_at"),
    failedAt: ts("failed_at"),
    lastStatus: integer("last_status"),
    lastError: text("last_error"),
  },
  (t) => [
    index("webhook_deliveries_due_idx").on(t.nextAttemptAt).where(sql`delivered_at is null and failed_at is null`),
    index("webhook_deliveries_type_created_idx").on(t.type, t.createdAt),
  ],
);

/* --------------------------------------------------------- SKEELZ Connect */

/**
 * Keys other systems use to call /api/v1 (docs/connect-api.md), issued at /admin/api.
 * Only the sha256 of a key is stored; `prefix` is the first characters after `sk_admin_`, for lists.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull(),
    scopes: text("scopes").array().notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at"),
    lastUsedAt: ts("last_used_at"),
    lastUsedIp: text("last_used_ip"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [uniqueIndex("api_keys_hash_idx").on(t.hash)],
);

/** How this app calls the other SKEELZ apps: one row per peer, its key encrypted (src/lib/connect/crypto.ts). */
export const connections = pgTable(
  "connections",
  {
    peer: text("peer").primaryKey(),
    baseUrl: text("base_url").notNull(),
    keyCiphertext: text("key_ciphertext").notNull(),
    keyLast4: text("key_last4").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    updatedBy: text("updated_by").notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    lastCheckAt: ts("last_check_at"),
    lastCheckOk: boolean("last_check_ok"),
    lastCheckDetail: text("last_check_detail"),
  },
  (t) => [check("connections_peer_check", sql`${t.peer} in ('admin', 'crm', 'site')`)],
);

/* ------------------------------------------------------------------ texts */

/** Admin-edited copy for pages such as the accessibility statement; src/lib/texts/registry.ts lists the texts. */
export const siteTexts = pgTable("site_texts", {
  key: text("key").primaryKey(),
  body: text("body").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Every saved version of a text, so any edit can be undone. The newest version is the current text. */
export const siteTextVersions = pgTable(
  "site_text_versions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    key: text("key").notNull(),
    body: text("body").notNull(),
    savedBy: text("saved_by").notNull(),
    savedAt: ts("saved_at").notNull().defaultNow(),
  },
  (t) => [index("site_text_versions_key_idx").on(t.key, t.id)],
);

/** Schema discovery runs, generated on the server so credentials never leave it. */
export const sfSchemaReports = pgTable("sf_schema_reports", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  createdAt: ts("created_at").notNull().defaultNow(),
  createdBy: text("created_by").notNull(),
  report: jsonb("report").$type<SchemaReport>().notNull(),
  markdown: text("markdown").notNull(),
});

/* -------------------------------------------------------------------- MCP */

/*
 * The MCP server (docs/mcp.md): AI clients such as Claude connect at /mcp with OAuth 2.1 + PKCE.
 * The person signs in with the site's own Google sign-in (xhostd) and approves the connection;
 * what the connection may do is their site role, read again on every call, and at most the
 * ceiling (`max_role`) they chose when approving. Only sha256 hashes of codes and tokens are kept.
 */

/**
 * Every call made with an API key (docs/connect-api.md §1), for the key's page at /admin/api/[id]:
 * when, which endpoint and query, the answer's status, from where and how long it took. Calls with
 * no valid key are not here (they are in the activity log as api.denied). Purged with the other logs.
 */
export const apiCalls = pgTable(
  "api_calls",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** api_keys.id, or `env:<NAME>` for a legacy env key. */
    keyId: text("key_id").notNull(),
    keyName: text("key_name").notNull(),
    at: ts("at").notNull().defaultNow(),
    method: text("method").notNull(),
    /** The path and query as called (at most 500 characters). */
    path: text("path").notNull(),
    status: integer("status").notNull(),
    ip: text("ip"),
    ms: integer("ms"),
  },
  (t) => [index("api_calls_key_idx").on(t.keyId, t.at)],
);

/** Clients that registered themselves (RFC 7591). Public clients: PKCE, no secret. */
export const mcpClients = pgTable("mcp_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  createdIp: text("created_ip"),
});

/** Authorization codes, single use, ten minutes. */
export const mcpCodes = pgTable(
  "mcp_codes",
  {
    hash: text("hash").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => mcpClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    maxRole: text("max_role").$type<Role>().notNull(),
    /** Staff data asked for on the consent screen (docs/staff.md); the grant takes it only if the person is still a staff manager. */
    staffData: boolean("staff_data").notNull().default(false),
    /** CV text (the cv_text tool) asked for on the consent screen: an unticked box, off unless the person ticks it. */
    cvText: boolean("cv_text").notNull().default(false),
    expiresAt: ts("expires_at").notNull(),
  },
  (t) => [check("mcp_codes_role_check", sql`${t.maxRole} in ('viewer', 'editor', 'admin')`)],
);

/** One approved connection: a person, a client, a role ceiling, and its current token pair. */
export const mcpGrants = pgTable(
  "mcp_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => mcpClients.id, { onDelete: "cascade" }),
    maxRole: text("max_role").$type<Role>().notNull(),
    /** Staff tools (hours and activity per employee) for this connection; off until a staff manager turns it on (docs/staff.md). */
    staffData: boolean("staff_data").notNull().default(false),
    /** The cv_text tool (the full text of one candidate file) for this connection; off until the person turns it on (docs/mcp.md). */
    cvText: boolean("cv_text").notNull().default(false),
    accessHash: text("access_hash").notNull(),
    accessExpiresAt: ts("access_expires_at").notNull(),
    refreshHash: text("refresh_hash").notNull(),
    refreshExpiresAt: ts("refresh_expires_at").notNull(),
    /** The refresh token this one replaced: presented again, it means a copy is in other hands, and the grant is revoked. */
    prevRefreshHash: text("prev_refresh_hash"),
    /** When the refresh token was last rotated: the previous one presented again within a minute is a client's own retry, not theft. */
    rotatedAt: ts("rotated_at"),
    /** The authorization code the grant was redeemed from: a replay of it revokes the grant (RFC 6749 §4.1.2). */
    codeHash: text("code_hash"),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastUsedAt: ts("last_used_at"),
    lastUsedIp: text("last_used_ip"),
    calls: integer("calls").notNull().default(0),
    revokedAt: ts("revoked_at"),
    revokedBy: text("revoked_by"),
  },
  (t) => [
    check("mcp_grants_role_check", sql`${t.maxRole} in ('viewer', 'editor', 'admin')`),
    uniqueIndex("mcp_grants_access_idx").on(t.accessHash),
    uniqueIndex("mcp_grants_refresh_idx").on(t.refreshHash),
    index("mcp_grants_user_idx").on(t.userId),
    index("mcp_grants_prev_refresh_idx").on(t.prevRefreshHash),
    index("mcp_grants_code_idx").on(t.codeHash),
  ],
);
