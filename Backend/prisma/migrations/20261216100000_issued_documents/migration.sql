-- Offer letters & certificates issued from Admin, with the exact PDF handed out (see utils/issuedDocuments.js).
-- CreateTable
CREATE TABLE `issued_documents` (
    `id` VARCHAR(191) NOT NULL,
    `type` ENUM('offer_letter', 'certificate') NOT NULL,
    `refNo` VARCHAR(40) NOT NULL,
    `serial` INTEGER NOT NULL,
    `verifyCode` VARCHAR(16) NOT NULL,
    `recipientName` VARCHAR(120) NOT NULL,
    `recipientEmail` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `college` VARCHAR(150) NOT NULL DEFAULT '',
    `enrollmentNumber` VARCHAR(60) NOT NULL DEFAULT '',
    `domain` VARCHAR(120) NOT NULL,
    `position` VARCHAR(150) NOT NULL,
    `mode` VARCHAR(40) NOT NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NOT NULL,
    `durationLabel` VARCHAR(40) NOT NULL,
    `issueDate` DATE NOT NULL,
    `stipend` VARCHAR(80) NOT NULL DEFAULT '',
    `keyAreas` VARCHAR(2000) NOT NULL DEFAULT '',
    `signatoryName` VARCHAR(80) NOT NULL,
    `signatoryTitle` VARCHAR(80) NOT NULL,
    `offerLetterId` VARCHAR(191) NULL,
    `dedupeKey` CHAR(64) NULL,
    `contentHash` CHAR(64) NOT NULL,
    `pdfSha256` CHAR(64) NOT NULL,
    `signature` CHAR(64) NOT NULL,
    `pdf` MEDIUMBLOB NOT NULL,
    `status` ENUM('valid', 'revoked') NOT NULL DEFAULT 'valid',
    `revokedAt` DATETIME(3) NULL,
    `revokeReason` VARCHAR(255) NOT NULL DEFAULT '',
    `issuedById` VARCHAR(191) NULL,
    `issuedByEmail` VARCHAR(191) NOT NULL DEFAULT '',
    `emailedAt` DATETIME(3) NULL,
    `verifyCount` INTEGER NOT NULL DEFAULT 0,
    `lastVerifiedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `issued_documents_refNo_key`(`refNo`),
    UNIQUE INDEX `issued_documents_verifyCode_key`(`verifyCode`),
    UNIQUE INDEX `issued_documents_dedupeKey_key`(`dedupeKey`),
    UNIQUE INDEX `issued_documents_pdfSha256_key`(`pdfSha256`),
    INDEX `issued_documents_recipientEmail_idx`(`recipientEmail`),
    INDEX `issued_documents_userId_idx`(`userId`),
    INDEX `issued_documents_type_createdAt_idx`(`type`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `issued_documents` ADD CONSTRAINT `issued_documents_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issued_documents` ADD CONSTRAINT `issued_documents_offerLetterId_fkey` FOREIGN KEY (`offerLetterId`) REFERENCES `issued_documents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

