const { prisma } = require("../db");

// The old address /programs/android-development was left pointing at the
// Data Science / Analytics track: an Android track was once edited into Data
// Science in Admin, so its old address followed that program. There is no
// Android track any more, so the link is removed here and the address is sent
// to the Training + Internship page by a fixed rule in
// Frontend/public/_redirects instead (remove that rule if an Android track
// ever comes back with this address).
//
// Render has no shell, so this runs as a startup step; "once" is remembered in
// the settings table, so a redirect an admin's change creates later is kept.
const FLAG = "android_redirect_removed";
const OLD_SLUG = "android-development";

async function removeAndroidRedirectOnce() {
  const done = await prisma.setting.findUnique({ where: { key: FLAG } });
  if (done) return { ran: false, reason: "already done" };

  const { count } = await prisma.courseSlugRedirect.deleteMany({ where: { oldSlug: OLD_SLUG } });
  if (count) console.log(`[programs] removed the old /programs/${OLD_SLUG} link to another track`);
  // Recorded after the work, so a run that failed half-way tries again next start.
  await prisma.setting.upsert({
    where: { key: FLAG },
    create: { key: FLAG, value: { at: new Date().toISOString(), removed: count } },
    update: {},
  });
  return { ran: true, removed: count };
}

module.exports = { removeAndroidRedirectOnce, FLAG, OLD_SLUG };
