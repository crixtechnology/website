-- Students imported by an admin from Excel (Admin → Import students):
-- internshipDomain is the domain they chose, as written in the sheet;
-- importedAt is when an import created or last updated the account.
ALTER TABLE `users`
  ADD COLUMN `internshipDomain` VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN `importedAt` DATETIME(3) NULL;
