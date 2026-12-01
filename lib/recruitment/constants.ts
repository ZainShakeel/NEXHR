/** Client-safe recruitment constants (no server imports). */
export const STAGES = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED"] as const;
export type Stage = (typeof STAGES)[number];
/** Stages shown as open pipeline columns (REJECTED is rendered as a collapsed column). */
export const PIPELINE_STAGES: Stage[] = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED"];
export const STAGE_LABEL: Record<Stage, string> = {
  APPLIED: "Applied", SCREENING: "Screening", INTERVIEW: "Interview", OFFER: "Offer", HIRED: "Hired", REJECTED: "Rejected",
};
export const STAGE_DOT: Record<Stage, string> = {
  APPLIED: "bg-sky-500", SCREENING: "bg-amber-500", INTERVIEW: "bg-indigo-500", OFFER: "bg-violet-500", HIRED: "bg-emerald-500", REJECTED: "bg-red-500",
};

export const SOURCES = ["CAREERS_PAGE", "REFERRAL", "LINKEDIN", "AGENCY", "OTHER"] as const;
export const SOURCE_LABEL: Record<string, string> = {
  CAREERS_PAGE: "Careers page", REFERRAL: "Referral", LINKEDIN: "LinkedIn", AGENCY: "Agency", OTHER: "Other",
};

export const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"] as const;
export const EMPLOYMENT_LABEL: Record<string, string> = { FULL_TIME: "Full-time", PART_TIME: "Part-time", CONTRACT: "Contract", INTERN: "Internship" };

export const WORK_MODES = ["ONSITE", "HYBRID", "REMOTE"] as const;
export const WORK_MODE_LABEL: Record<string, string> = { ONSITE: "On-site", HYBRID: "Hybrid", REMOTE: "Remote" };

export const INTERVIEW_MODES = ["ONSITE", "VIDEO", "PHONE"] as const;
export const INTERVIEW_MODE_LABEL: Record<string, string> = { ONSITE: "On-site", VIDEO: "Video call", PHONE: "Phone" };

export const JOB_STATUSES = ["DRAFT", "OPEN", "ON_HOLD", "CLOSED"] as const;
