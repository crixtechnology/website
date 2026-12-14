-- The Web Development ("web") and Web Fundamentals ("webfundamentals") question
-- banks are removed. Roles that drew their technical section from either now
-- use the Frontend (React & JavaScript) bank — the nearest fit for HTML, CSS
-- and JavaScript work — and those banks' questions are deleted. Tests already
-- taken keep their own copy of every question (test_attempts.paper), so their
-- scores and reviews are unaffected.
UPDATE `job_openings` SET `techCategory` = 'frontend' WHERE `techCategory` IN ('web', 'webfundamentals');
DELETE FROM `test_questions` WHERE `category` IN ('web', 'webfundamentals');

-- A new role's default technical bank (was 'web').
ALTER TABLE `job_openings` ALTER COLUMN `techCategory` SET DEFAULT 'fullstack';
