import type { Job } from "@print-planner/contracts";

const minute = 60_000;

export type DueHint = {
  // Estimated printing until the job is finished: every job ahead of it plus its own.
  finishMinutes: number;
  due: { date: Date; fits: boolean } | null;
};

// A due date names a whole day, so a job is on time when it finishes before that day ends where
// the user is.
function endOfDay(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
}

// A date-only string is read as UTC by the Date constructor; with a time and no offset it is read
// as local time, which is the day the user picked.
function localDay(date: string): Date {
  return new Date(`${date}T00:00`);
}

// The queue is printed back to back from now. A printing job counts with its whole estimate,
// because how far a print has got is not recorded.
export function withDueHints(jobs: Job[], now: Date): { job: Job; hint: DueHint }[] {
  let finishMinutes = 0;
  return jobs.map((job) => {
    finishMinutes += job.project.totalMinutes;
    const { dueDate } = job.project;
    if (dueDate === null) {
      return { job, hint: { finishMinutes, due: null } };
    }
    const date = localDay(dueDate);
    const fits = now.getTime() + finishMinutes * minute <= endOfDay(date).getTime();
    return { job, hint: { finishMinutes, due: { date, fits } } };
  });
}
