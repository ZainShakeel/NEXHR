import type { AutomationJob } from "..";
import { peopleJobs } from "./people";
import { attendanceJobs } from "./attendance";
import { leaveJobs } from "./leave";
import { payrollJobs } from "./payroll";
import { engagementJobs } from "./engagement";
import { platformJobs } from "./platform";

/** Registry of all automation jobs (each module owns its own file in this folder). */
export const JOBS: AutomationJob[] = [...attendanceJobs, ...leaveJobs, ...payrollJobs, ...peopleJobs, ...engagementJobs, ...platformJobs];
