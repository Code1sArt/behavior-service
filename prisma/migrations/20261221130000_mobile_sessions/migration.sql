CREATE TABLE `MobileSession` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `otp` BOOLEAN NOT NULL,
  `credentialVersion` CHAR(64) NOT NULL,
  `currentHash` CHAR(64) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `revokedAt` DATETIME(3) NULL,
  INDEX `MobileSession_userId_idx` (`userId`),
  INDEX `MobileSession_expiresAt_idx` (`expiresAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `MobileSession_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `MobileRefreshToken` (
  `hash` CHAR(64) NOT NULL,
  `sessionId` VARCHAR(191) NOT NULL,
  INDEX `MobileRefreshToken_sessionId_idx` (`sessionId`),
  PRIMARY KEY (`hash`),
  CONSTRAINT `MobileRefreshToken_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `MobileSession` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
