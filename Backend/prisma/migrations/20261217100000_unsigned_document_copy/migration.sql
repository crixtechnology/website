-- A copy of each issued document without the signature and stamp images (utils/issuedDocuments.js ensurePlainPdf).
-- AlterTable
ALTER TABLE `issued_documents` ADD COLUMN `pdfPlain` MEDIUMBLOB NULL,
    ADD COLUMN `plainSha256` CHAR(64) NULL,
    ADD COLUMN `plainSignature` CHAR(64) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `issued_documents_plainSha256_key` ON `issued_documents`(`plainSha256`);

