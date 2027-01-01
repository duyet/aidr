// Clerk `user.deleted`. One batch. The clerk_users row stays, with the email
// cleared and deleted_at set: it is the only durable marker that this Clerk
// id is gone. Deleting the row would let a late user.created, or clerk-sync
// after it had already read the user, insert the account again. Signup counts
// ignore rows with deleted_at set.
//
// Clerk user id columns, and what a deletion does with each:
//   clerk_users.id                    keep the row, email NULL, deleted_at set
//   clerk_verified_emails.user_id     NOT NULL, delete the rows
//   item_votes.user_id                NOT NULL, delete the rows
//   submissions.user_id, user_name    set NULL, with ip_hash, anonymous_id,
//                                     and origin_detail on email submissions
//   translation_suggestions.user_id,  set NULL, with user_name and ip_hash
//     user_name
//   user_prefs.user_id                primary key, delete the row
//   contributor_emails.user_id        NOT NULL and holds the address, delete
//   contributor_email_sends.user_id   NOT NULL, delete
//   inbound_emails.user_id            set NULL, with sender_email
//   clerk_sync_attempts.user_id       primary key, delete
//   admin_audit.actor                 "clerk:<id>", set NULL
//   jev_panel_verdicts.override_actor "clerk:<id>", set NULL
//   translations.qa_reviewer_model    "human:clerk:<id>", set NULL
// inbound_emails.sender_hash is NOT NULL, so the hash of the address stays.
// translation_review_resolutions.actor, and translation_review_attempts
// reviewer_model and model_fingerprint, are append-only: update and delete
// abort, so an operator id there cannot be cleared without a migration.

const TOMBSTONE_SQL = `INSERT INTO clerk_users (
  id, email, email_verified, created_at, updated_at, deleted_at, source_updated_at
) VALUES (?, NULL, 0, ?, ?, ?, NULL)
ON CONFLICT(id) DO UPDATE SET
  email = NULL,
  email_verified = 0,
  updated_at = excluded.updated_at,
  deleted_at = COALESCE(clerk_users.deleted_at, excluded.deleted_at)`;

type AccountDb = Pick<D1Database, "prepare" | "batch">;

export async function eraseDeletedAccount(
  db: AccountDb,
  userId: string,
  at: number
): Promise<void> {
  const actor = `clerk:${userId}`;
  await db.batch([
    db.prepare(TOMBSTONE_SQL).bind(userId, at, at, at),
    db
      .prepare("DELETE FROM clerk_verified_emails WHERE user_id = ?")
      .bind(userId),
    db.prepare("DELETE FROM item_votes WHERE user_id = ?").bind(userId),
    db
      .prepare(
        `UPDATE submissions
           SET user_id = NULL,
               user_name = NULL,
               ip_hash = NULL,
               anonymous_id = NULL,
               origin_detail = CASE
                 WHEN origin LIKE 'email%' THEN NULL
                 ELSE origin_detail
               END
         WHERE user_id = ?`
      )
      .bind(userId),
    db
      .prepare(
        `UPDATE translation_suggestions
           SET user_id = NULL, user_name = NULL, ip_hash = NULL
         WHERE user_id = ?`
      )
      .bind(userId),
    db.prepare("DELETE FROM user_prefs WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM contributor_emails WHERE user_id = ?").bind(userId),
    db
      .prepare("DELETE FROM contributor_email_sends WHERE user_id = ?")
      .bind(userId),
    db
      .prepare(
        `UPDATE inbound_emails
           SET user_id = NULL, sender_email = NULL
         WHERE user_id = ?`
      )
      .bind(userId),
    db
      .prepare("DELETE FROM clerk_sync_attempts WHERE user_id = ?")
      .bind(userId),
    db
      .prepare("UPDATE admin_audit SET actor = NULL WHERE actor = ?")
      .bind(actor),
    db
      .prepare(
        "UPDATE jev_panel_verdicts SET override_actor = NULL WHERE override_actor = ?"
      )
      .bind(actor),
    db
      .prepare(
        "UPDATE translations SET qa_reviewer_model = NULL WHERE qa_reviewer_model = ?"
      )
      .bind(`human:${actor}`),
  ]);
}
