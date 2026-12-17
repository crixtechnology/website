-- Editable wording for offer letters and certificates, and the wording each issued document was made with (utils/documentTemplates.js).
-- AlterTable
ALTER TABLE `issued_documents` ADD COLUMN `content` TEXT NULL,
    ADD COLUMN `templateName` VARCHAR(80) NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE `document_templates` (
    `id` VARCHAR(191) NOT NULL,
    `type` ENUM('offer_letter', 'certificate') NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `domains` VARCHAR(1000) NOT NULL DEFAULT '',
    `title` VARCHAR(80) NOT NULL DEFAULT '',
    `body` TEXT NOT NULL,
    `keyAreas` VARCHAR(2000) NOT NULL DEFAULT '',
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `document_templates_type_name_key`(`type`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

