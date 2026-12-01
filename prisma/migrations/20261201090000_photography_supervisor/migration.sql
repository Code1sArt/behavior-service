ALTER TABLE `PhotographyBooking` ADD COLUMN `supervisorId` VARCHAR(191) NULL;
CREATE INDEX `PhotographyBooking_supervisorId_idx` ON `PhotographyBooking`(`supervisorId`);
ALTER TABLE `PhotographyBooking` ADD CONSTRAINT `PhotographyBooking_supervisorId_fkey` FOREIGN KEY (`supervisorId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
