-- Preserve legacy exchange entries with zero outgoing and/or incoming amounts.
-- These entries remain visible in the ledger but do not change cashbox balances.

BEGIN;

ALTER TABLE cash_transfers
  DROP CONSTRAINT IF EXISTS cash_transfers_amount_out_check;

ALTER TABLE cash_transfers
  DROP CONSTRAINT IF EXISTS cash_transfers_amount_in_check;

ALTER TABLE cash_transfers
  ADD CONSTRAINT cash_transfers_amount_out_nonnegative_check
  CHECK (amount_out >= 0) NOT VALID;

ALTER TABLE cash_transfers
  ADD CONSTRAINT cash_transfers_amount_in_nonnegative_check
  CHECK (amount_in >= 0) NOT VALID;

ALTER TABLE cash_transfers
  VALIDATE CONSTRAINT cash_transfers_amount_out_nonnegative_check;

ALTER TABLE cash_transfers
  VALIDATE CONSTRAINT cash_transfers_amount_in_nonnegative_check;

COMMIT;
