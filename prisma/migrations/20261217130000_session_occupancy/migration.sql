BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "GameSession"
ADD CONSTRAINT "GameSession_no_active_overlap"
EXCLUDE USING gist (
  "consoleId" WITH =,
  (tsrange(
    "startTime",
    CASE WHEN status = 'PAUSED' OR "billingType" = 'POSTPAID' THEN NULL ELSE "endTime" END,
    '[)'
  )) WITH &&
)
WHERE (status IN ('ACTIVE', 'PAUSED'));

COMMIT;
