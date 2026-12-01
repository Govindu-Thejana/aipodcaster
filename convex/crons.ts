import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

// Removes generated/uploaded files that were never attached to a podcast.
crons.hourly(
  "delete abandoned pending files",
  { minuteUTC: 0 },
  internal.files.deleteAbandonedFiles
);

export default crons;
