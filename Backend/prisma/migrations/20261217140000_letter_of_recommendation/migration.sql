-- Letters of Recommendation join offer letters and certificates (utils/issuedDocuments.js).
-- AlterTable
ALTER TABLE `issued_documents` MODIFY `type` ENUM('offer_letter', 'certificate', 'lor') NOT NULL;

-- AlterTable
ALTER TABLE `document_templates` MODIFY `type` ENUM('offer_letter', 'certificate', 'lor') NOT NULL;

