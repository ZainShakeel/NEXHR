import type { Asset } from "@prisma/client";
import { Button, Checkbox, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { ymd } from "@/lib/dates";
import { ASSET_CATEGORIES, ASSET_CONDITIONS } from "@/lib/assets";
import { assignAsset, markRepaired, returnAsset, saveAsset } from "@/app/(app)/assets/actions";
import { EmployeeSelect } from "./EmployeeOptions";

/** Add / edit form. `suggestedTag` pre-fills the tag for a new asset. */
export function AssetForm({ asset, suggestedTag, currency, maxDate }: { asset?: Asset; suggestedTag?: string; currency: string; maxDate: string }) {
  const conditions = asset?.condition && !ASSET_CONDITIONS.includes(asset.condition) ? [...ASSET_CONDITIONS, asset.condition] : ASSET_CONDITIONS;
  return (
    <ActionForm action={saveAsset} submitLabel={asset ? "Save changes" : "Add asset"}>
      {asset && <input type="hidden" name="id" value={asset.id} />}
      <FormGrid>
        <Field label="Name" required><Input name="name" required maxLength={120} defaultValue={asset?.name} placeholder="e.g. Dell Latitude 5440" /></Field>
        <Field label="Asset tag" required hint="Must be unique"><Input name="tag" required maxLength={40} defaultValue={asset?.tag ?? suggestedTag} className="uppercase" /></Field>
        <Field label="Category" required hint="Pick from the list or type your own">
          <Input name="category" required maxLength={60} list="asset-category-options" defaultValue={asset?.category ?? "Laptop"} autoComplete="off" />
          <datalist id="asset-category-options">{ASSET_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Serial number"><Input name="serialNumber" maxLength={120} defaultValue={asset?.serialNumber ?? ""} /></Field>
        <Field label="Purchase date"><Input name="purchaseDate" type="date" max={maxDate} defaultValue={ymd(asset?.purchaseDate)} /></Field>
        <Field label={`Cost (${currency})`}><Input name="cost" type="number" min="0" step="0.01" defaultValue={asset?.cost ?? ""} /></Field>
        <Field label="Condition">
          <Select name="condition" defaultValue={asset?.condition ?? "Good"}>{conditions.map((c) => <option key={c} value={c}>{c}</option>)}</Select>
        </Field>
      </FormGrid>
      <Field label="Notes"><Textarea name="notes" maxLength={1000} defaultValue={asset?.notes ?? ""} placeholder="Specifications, warranty, accessories…" /></Field>
    </ActionForm>
  );
}

/**
 * The next-step action for an asset: Assign (available), Return (assigned) or Mark repaired (in repair).
 * Must be rendered inside an <EmployeeOptionsProvider>.
 */
export function AssetFlowButton({ asset, holder, primary }: { asset: Pick<Asset, "id" | "name" | "tag" | "status" | "condition">; holder?: string | null; primary?: boolean }) {
  const variant = primary ? "primary" : "outline";
  const size = primary ? "md" : "sm";
  if (asset.status === "AVAILABLE") {
    return (
      <Modal trigger={<Button variant={variant} size={size}>Assign</Button>} title="Assign asset" description={`${asset.name} · ${asset.tag}`}>
        <ActionForm action={assignAsset} submitLabel="Assign">
          <input type="hidden" name="id" value={asset.id} />
          <Field label="Employee" required><EmployeeSelect /></Field>
          <Field label="Note"><Textarea name="note" rows={2} maxLength={500} placeholder="Accessories handed over, purpose…" /></Field>
        </ActionForm>
      </Modal>
    );
  }
  if (asset.status === "ASSIGNED") {
    return (
      <Modal trigger={<Button variant={variant} size={size}>Return</Button>} title="Record return" description={`${asset.name} · ${asset.tag}${holder ? ` · from ${holder}` : ""}`}>
        <ActionForm action={returnAsset} submitLabel="Record return">
          <input type="hidden" name="id" value={asset.id} />
          <Field label="Condition on return">
            <Select name="condition" defaultValue={asset.condition && ASSET_CONDITIONS.includes(asset.condition) ? asset.condition : "Good"}>{ASSET_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}</Select>
          </Field>
          <Field label="Note"><Textarea name="note" rows={2} maxLength={500} placeholder="Missing accessories, damage…" /></Field>
          <Checkbox name="repair" label="Send for repair instead of returning to available stock" />
        </ActionForm>
      </Modal>
    );
  }
  if (asset.status === "IN_REPAIR") {
    return <ActionButton action={markRepaired.bind(null, asset.id)} variant={variant} size={size} confirm={`Mark ${asset.tag} as repaired and available?`}>Mark repaired</ActionButton>;
  }
  return null;
}
