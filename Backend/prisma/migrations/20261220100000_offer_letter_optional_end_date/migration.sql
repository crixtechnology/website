-- Offer letters no longer have an end date.
ALTER TABLE `issued_documents` MODIFY `endDate` DATE NULL;
