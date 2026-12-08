-- AlterTable
ALTER TABLE `payments` ADD COLUMN `referrerCode` VARCHAR(191) NOT NULL DEFAULT '',
    ADD COLUMN `referrerId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `referral_earnings` (
    `id` VARCHAR(191) NOT NULL,
    `referrerId` VARCHAR(191) NOT NULL,
    `buyerId` VARCHAR(191) NULL,
    `buyerName` VARCHAR(191) NOT NULL DEFAULT '',
    `paymentId` VARCHAR(191) NOT NULL,
    `itemTitle` VARCHAR(191) NOT NULL DEFAULT '',
    `purchaseAmount` INTEGER NOT NULL,
    `percent` INTEGER NOT NULL,
    `amount` INTEGER NOT NULL,
    `availableAt` DATETIME(3) NOT NULL,
    `cancelledAt` DATETIME(3) NULL,
    `cancelReason` VARCHAR(191) NOT NULL DEFAULT '',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `referral_earnings_paymentId_key`(`paymentId`),
    INDEX `referral_earnings_referrerId_idx`(`referrerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `referral_payouts` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `amount` INTEGER NOT NULL,
    `upiId` VARCHAR(100) NOT NULL,
    `upiName` VARCHAR(100) NOT NULL DEFAULT '',
    `status` ENUM('requested', 'paid', 'rejected') NOT NULL DEFAULT 'requested',
    `dueBy` DATETIME(3) NOT NULL,
    `paidAt` DATETIME(3) NULL,
    `reference` VARCHAR(100) NOT NULL DEFAULT '',
    `adminNote` VARCHAR(200) NOT NULL DEFAULT '',
    `handledBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `referral_payouts_userId_status_idx`(`userId`, `status`),
    INDEX `referral_payouts_status_dueBy_idx`(`status`, `dueBy`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `referral_earnings` ADD CONSTRAINT `referral_earnings_referrerId_fkey` FOREIGN KEY (`referrerId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `referral_payouts` ADD CONSTRAINT `referral_payouts_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

