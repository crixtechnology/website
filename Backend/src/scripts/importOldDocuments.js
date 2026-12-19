// Registers offer letters and certificates issued before the document registry
// (made with the old Word tool), so they can be checked on /verify too.
//
//   node src/scripts/importOldDocuments.js <folder>            checks only
//   node src/scripts/importOldDocuments.js <folder> --commit   saves them
//
// <folder>/manifest.json lists each document's printed details and its PDF
// (`file`, relative to the folder) with that file's `sha256`. It holds
// students' personal details: never put one in the repository.
// Safe to run again: a reference no. already registered is left as it is.
// Run it on the server whose signing key the site uses (see signingKey()).
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { prisma } = require("../db");
const docs = require("../utils/issuedDocuments");

async function main() {
  const folder = process.argv[2];
  const commit = process.argv.includes("--commit");
  if (!folder) throw new Error("Give the folder that holds manifest.json.");
  const list = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
  const count = { new: 0, existing: 0, problem: 0 };
  for (const item of list) {
    const pdf = fs.readFileSync(path.join(folder, item.file));
    const r = docs.sha256(pdf) !== item.sha256
      ? { error: "the PDF is not the one in the manifest" }
      : await docs.registerOldDocument(item, pdf, { commit });
    if (r.error) { count.problem++; console.log(`PROBLEM ${item.refNo}: ${r.error}`); }
    else count[r.existing ? "existing" : "new"]++;
  }
  console.log(`${list.length} documents: ${count.new} ${commit ? "registered" : "ready to register"}, ${count.existing} already registered, ${count.problem} with problems.`);
  if (count.problem) process.exitCode = 1;
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
