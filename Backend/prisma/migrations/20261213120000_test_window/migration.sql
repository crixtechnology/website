-- When a role's aptitude test can be started (null = no limit on that side).
ALTER TABLE `job_openings`
  ADD COLUMN `testOpensAt` DATETIME(3) NULL,
  ADD COLUMN `testClosesAt` DATETIME(3) NULL;
