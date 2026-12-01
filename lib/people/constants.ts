/** Pure constants for the People module (safe to import from client components). */
export const GENDERS = ["Male", "Female", "Other"];
export const MARITAL_STATUSES = ["Single", "Married", "Divorced", "Widowed"];
export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
export const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"] as const;
export const WORK_MODES = ["ONSITE", "REMOTE", "HYBRID"];
export const EMPLOYEE_STATUSES = ["PROBATION", "ACTIVE", "NOTICE_PERIOD", "RESIGNED", "TERMINATED"] as const;
/** Statuses of people who currently work for the company. */
export const WORKING_STATUSES = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] as const;
export const EXITED_STATUSES = ["RESIGNED", "TERMINATED"] as const;
export const PAYMENT_MODES = ["BANK", "CASH", "CHEQUE"] as const;
export const ACCESS_ROLES = ["EMPLOYEE", "MANAGER", "HR_ADMIN"] as const;
export const ROLE_LABEL: Record<string, string> = { EMPLOYEE: "Employee", MANAGER: "Manager", HR_ADMIN: "HR admin", OWNER: "Owner" };
export const DOC_CATEGORIES = ["CNIC", "Contract", "Degree", "Experience", "Other"];
export const PAGE_SIZE = 25;

/** Columns of the bulk-import CSV template (order matters only for the template itself). */
export const IMPORT_COLUMNS = [
  "first_name", "last_name", "email", "join_date", "department", "designation", "branch", "manager_email", "employment_type",
  "basic_salary", "confirmed", "phone", "gender", "date_of_birth", "cnic", "father_name", "personal_email", "address", "city",
] as const;
export const IMPORT_REQUIRED = ["first_name", "last_name", "email", "join_date"] as const;

export interface Option { id: string; label: string }
export interface OrgOptions { departments: Option[]; designations: Option[]; branches: Option[]; shifts: Option[]; managers: Option[] }
