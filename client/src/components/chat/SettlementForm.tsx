// Create or edit a settlement (SRS FR-109 to FR-111, FR-116, FR-118). OWNER: D
// No real payments: the requester writes where to send the money (client decision).
import { useState, type FormEvent } from "react";
import { errorMessage, fieldErrors } from "../../api/client";
import { createSettlement, updateSettlement } from "../../api/settlements";
import type { PartyMember, Settlement, SettlementInput } from "../../api/types";
import { formatKrw } from "../../lib/format";
import { Button, Checkbox, TextField, useToast } from "../ui";
import { Modal } from "./Modal";

const ACCOUNT_KEY = "bb.lastReceivingInfo";

function rememberedAccount() {
  try {
    return localStorage.getItem(ACCOUNT_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Same rule as the server: floor(total / n), the requester covers the leftover won. */
export function previewSplit(total: number, ids: string[], requesterId: string) {
  if (!Number.isInteger(total) || total <= 0 || ids.length === 0) return {};
  const base = Math.floor(total / ids.length);
  const rest = total - base * ids.length;
  const taker = ids.includes(requesterId) ? requesterId : ids[0];
  return Object.fromEntries(ids.map((id) => [id, base + (id === taker ? rest : 0)]));
}

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (s: Settlement) => void;
  partyId: string;
  members: PartyMember[];
  me: { id: string };
  /** Pass a settlement to edit it. */
  editing?: Settlement;
};

export function SettlementForm({ open, onClose, onSaved, partyId, members, me, editing }: Props) {
  const toast = useToast();
  const [item, setItem] = useState(editing?.item ?? "");
  const [total, setTotal] = useState(editing ? String(editing.totalKrw) : "");
  const [account, setAccount] = useState(editing?.receivingInfo ?? rememberedAccount());
  const [selected, setSelected] = useState<string[]>(
    editing ? editing.shares.map((s) => s.userId) : members.map((m) => m.id),
  );
  const [custom, setCustom] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>(
    editing ? Object.fromEntries(editing.shares.map((s) => [s.userId, String(s.amountKrw)])) : {},
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const totalNum = Number(total.replace(/[,\s]/g, ""));
  const included = members.filter((m) => selected.includes(m.id));
  const equal = previewSplit(
    totalNum,
    included.map((m) => m.id),
    me.id,
  );
  const customSum = included.reduce((s, m) => s + (Number(amounts[m.id]) || 0), 0);

  function toggle(id: string) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!item.trim()) local.item = "Enter what the money was for.";
    if (!Number.isInteger(totalNum) || totalNum <= 0)
      local.totalKrw = "Enter the total in whole won.";
    if (!account.trim()) local.receivingInfo = "Enter where to send the money.";
    if (included.length === 0) local.memberIds = "Choose at least one member.";
    if (custom && customSum !== totalNum)
      local.customAmounts = `The amounts add up to ${formatKrw(customSum)}, not ${formatKrw(totalNum || 0)}.`;
    setErrors(local);
    if (Object.keys(local).length) return;

    const input: SettlementInput = {
      item: item.trim(),
      totalKrw: totalNum,
      receivingInfo: account.trim(),
      memberIds: included.map((m) => m.id),
      customAmounts: custom
        ? included.map((m) => ({ userId: m.id, amountKrw: Number(amounts[m.id]) || 0 }))
        : undefined,
    };
    setSaving(true);
    try {
      const saved = editing
        ? await updateSettlement(editing.id, input)
        : await createSettlement(partyId, input);
      try {
        localStorage.setItem(ACCOUNT_KEY, input.receivingInfo);
      } catch {
        /* storage not available - fine */
      }
      toast.success(editing ? "Settlement updated." : "Settlement posted in the chat.");
      onSaved(saved);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit settlement" : "Split a cost"}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField
          label="What was it for?"
          required
          placeholder="Cafe table fee, snacks..."
          value={item}
          onChange={(e) => setItem(e.target.value)}
          maxLength={50}
          error={errors.item}
        />
        <TextField
          label="Total amount (KRW)"
          required
          inputMode="numeric"
          placeholder="10000"
          value={total}
          onChange={(e) => setTotal(e.target.value.replace(/[^\d]/g, ""))}
          error={errors.totalKrw}
          hint={totalNum > 0 ? formatKrw(totalNum) : undefined}
        />
        <TextField
          label="Where should people send the money?"
          required
          placeholder="Kakao Bank 3333-01-1234567 (Your name)"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          maxLength={100}
          error={errors.receivingInfo}
          hint="Bank and account number. B&B never moves money - members transfer it themselves."
        />

        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Who shares this cost?</legend>
          {errors.memberIds && (
            <p className="mt-1 text-sm text-red-600" role="alert">
              {errors.memberIds}
            </p>
          )}
          <div
            className="mt-2 flex gap-1 rounded-lg bg-slate-100 p-1 text-sm"
            role="radiogroup"
            aria-label="How to split"
          >
            {[
              { value: false, label: "Split equally" },
              { value: true, label: "Custom amounts" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={custom === o.value}
                onClick={() => setCustom(o.value)}
                className={`flex-1 rounded-md px-3 py-1.5 font-medium ${custom === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {members.map((m) => {
              const on = selected.includes(m.id);
              return (
                <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <Checkbox
                    label={
                      <>
                        {m.nickname}
                        {m.id === me.id && <span className="text-slate-500"> (you)</span>}
                      </>
                    }
                    checked={on}
                    onChange={() => toggle(m.id)}
                  />
                  {on &&
                    (custom ? (
                      <input
                        aria-label={`Amount for ${m.nickname}`}
                        inputMode="numeric"
                        className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm"
                        value={amounts[m.id] ?? ""}
                        placeholder="0"
                        onChange={(e) =>
                          setAmounts((a) => ({
                            ...a,
                            [m.id]: e.target.value.replace(/[^\d]/g, ""),
                          }))
                        }
                      />
                    ) : (
                      <span className="text-sm tabular-nums text-slate-700">
                        {equal[m.id] !== undefined ? formatKrw(equal[m.id]) : "–"}
                      </span>
                    ))}
                </li>
              );
            })}
          </ul>
          {custom ? (
            <p
              className={`mt-2 text-sm ${customSum === totalNum ? "text-slate-500" : "text-red-600"}`}
              role={errors.customAmounts ? "alert" : undefined}
            >
              {errors.customAmounts ??
                `Sum: ${formatKrw(customSum)} of ${formatKrw(totalNum || 0)}`}
            </p>
          ) : (
            totalNum > 0 &&
            included.length > 1 &&
            totalNum % included.length !== 0 && (
              <p className="mt-2 text-xs text-slate-500">
                Amounts are rounded down to whole won;{" "}
                {included.some((m) => m.id === me.id) ? "you cover" : "the first person covers"} the
                extra {totalNum % included.length} KRW.
              </p>
            )
          )}
        </fieldset>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {editing ? "Save changes" : "Post to chat"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
