/** Hook-free form field groups shared by the add / edit employee forms (usable from server and client components). */
import { Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { humanize } from "@/lib/format";
import { BLOOD_GROUPS, GENDERS, MARITAL_STATUSES, PAYMENT_MODES, type Option } from "@/lib/people/constants";

export interface PersonDefaults {
  firstName?: string; lastName?: string; fatherName?: string | null; gender?: string | null; dateOfBirth?: string; cnic?: string | null;
  maritalStatus?: string | null; bloodGroup?: string | null; phone?: string | null; personalEmail?: string | null; address?: string | null; city?: string | null;
}
export interface BankDefaults { paymentMode?: string; bankName?: string | null; accountTitle?: string | null; accountNumber?: string | null; iban?: string | null }

export function Options({ items, empty }: { items: Option[]; empty?: string }) {
  return (
    <>
      {empty !== undefined && <option value="">{empty}</option>}
      {items.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </>
  );
}
export function PlainOptions({ items, empty, human }: { items: readonly string[]; empty?: string; human?: boolean }) {
  return (
    <>
      {empty !== undefined && <option value="">{empty}</option>}
      {items.map((o) => <option key={o} value={o}>{human ? humanize(o) : o}</option>)}
    </>
  );
}

/** Name, father's name, gender, date of birth, CNIC. */
export function IdentityFields({ d = {} }: { d?: PersonDefaults }) {
  return (
    <FormGrid cols={3}>
      <Field label="First name" required><Input name="firstName" required maxLength={60} defaultValue={d.firstName ?? ""} /></Field>
      <Field label="Last name" required><Input name="lastName" required maxLength={60} defaultValue={d.lastName ?? ""} /></Field>
      <Field label="Father's name"><Input name="fatherName" maxLength={100} defaultValue={d.fatherName ?? ""} /></Field>
      <Field label="Gender"><Select name="gender" defaultValue={d.gender ?? ""}><PlainOptions items={GENDERS} empty="Select" /></Select></Field>
      <Field label="Date of birth"><Input type="date" name="dateOfBirth" defaultValue={d.dateOfBirth ?? ""} /></Field>
      <Field label="CNIC" hint="13 digits"><Input name="cnic" placeholder="35202-1234567-1" defaultValue={d.cnic ?? ""} /></Field>
    </FormGrid>
  );
}

/** The fields an employee may edit themselves: phone, personal e-mail, address, city, marital status, blood group. */
export function ContactFields({ d = {}, cols = 3 }: { d?: PersonDefaults; cols?: 2 | 3 }) {
  return (
    <FormGrid cols={cols}>
      <Field label="Mobile phone"><Input name="phone" type="tel" placeholder="+92 300 1234567" defaultValue={d.phone ?? ""} /></Field>
      <Field label="Personal e-mail"><Input name="personalEmail" type="email" defaultValue={d.personalEmail ?? ""} /></Field>
      <Field label="City"><Input name="city" maxLength={80} defaultValue={d.city ?? ""} /></Field>
      <Field label="Marital status"><Select name="maritalStatus" defaultValue={d.maritalStatus ?? ""}><PlainOptions items={MARITAL_STATUSES} empty="Select" /></Select></Field>
      <Field label="Blood group"><Select name="bloodGroup" defaultValue={d.bloodGroup ?? ""}><PlainOptions items={BLOOD_GROUPS} empty="Select" /></Select></Field>
      <Field label="Address" className={cols === 3 ? "sm:col-span-2 lg:col-span-3" : "sm:col-span-2"}><Textarea name="address" rows={2} maxLength={300} defaultValue={d.address ?? ""} /></Field>
    </FormGrid>
  );
}

export function BankFields({ d = {}, cols = 3 }: { d?: BankDefaults; cols?: 2 | 3 }) {
  return (
    <FormGrid cols={cols}>
      <Field label="Payment mode"><Select name="paymentMode" defaultValue={d.paymentMode ?? "BANK"}><PlainOptions items={PAYMENT_MODES} human /></Select></Field>
      <Field label="Bank name"><Input name="bankName" maxLength={100} placeholder="e.g. Meezan Bank" defaultValue={d.bankName ?? ""} /></Field>
      <Field label="Account title"><Input name="accountTitle" maxLength={100} defaultValue={d.accountTitle ?? ""} /></Field>
      <Field label="Account number"><Input name="accountNumber" maxLength={40} defaultValue={d.accountNumber ?? ""} /></Field>
      <Field label="IBAN"><Input name="iban" placeholder="PK36SCBL0000001123456702" defaultValue={d.iban ?? ""} /></Field>
    </FormGrid>
  );
}

/** Titled block inside a long form. */
export function FormSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 w-full border-b border-line pb-2">
        <span className="block text-[15px] font-semibold text-ink">{title}</span>
        {description && <span className="block text-[13px] text-muted">{description}</span>}
      </legend>
      {children}
    </fieldset>
  );
}
