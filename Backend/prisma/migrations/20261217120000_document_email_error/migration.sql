-- Why the last email of an issued document to its student failed ("" when it was sent).
-- AlterTable
ALTER TABLE `issued_documents` ADD COLUMN `emailError` VARCHAR(255) NOT NULL DEFAULT '';

