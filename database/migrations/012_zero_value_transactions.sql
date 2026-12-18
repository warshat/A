-- Preserve valid legacy accounting entries whose amount is exactly zero.
-- The original v1 CHECK (amount > 0) rejected two existing zero-value income rows.
-- This migration changes no stored rows and does not alter transfer constraints.

BEGIN;

ALTER TABLE financial_transactions
  DROP CONSTRAINT IF EXISTS financial_transactions_amount_check;

ALTER TABLE financial_transactions
  DROP CONSTRAINT IF EXISTS financial_transactions_amount_nonnegative_check;

ALTER TABLE financial_transactions
  ADD CONSTRAINT financial_transactions_amount_nonnegative_check
  CHECK (amount >= 0) NOT VALID;

ALTER TABLE financial_transactions
  VALIDATE CONSTRAINT financial_transactions_amount_nonnegative_check;

COMMIT;
