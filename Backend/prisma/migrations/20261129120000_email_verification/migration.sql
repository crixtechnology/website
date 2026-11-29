-- Email confirmation at sign-up. emailVerifiedAt: when the owner proved the
-- address is theirs (an emailed code, a password reset, or Google). Google
-- accounts and admins already have that proof, so they start verified; older
-- accounts made from the login form start unverified and confirm from Profile.
-- signupPending: an account started from the login form whose code hasn't
-- been entered yet — it can't log in and isn't shown in Admin.
ALTER TABLE `users`
  ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL,
  ADD COLUMN `signupPending` BOOLEAN NOT NULL DEFAULT false;

UPDATE `users` SET `emailVerifiedAt` = `createdAt` WHERE `googleId` IS NOT NULL OR `role` = 'admin';
