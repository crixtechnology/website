-- A student can choose several internship domains (a Google Form's checkboxes
-- come out as "Python Developer, Data Scientist / Analyst"): room for all of them.
ALTER TABLE `users` MODIFY `internshipDomain` VARCHAR(255) NOT NULL DEFAULT '';
