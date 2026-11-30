// System settings (SRS FR-16, NFR-10). OWNER: A
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { fetchAdminSettings, saveAdminSettings } from "../../api/admin";
import { errorMessage, fieldErrors } from "../../api/client";
import {
  Button,
  Card,
  ErrorBox,
  LoadingBlock,
  SelectField,
  TextField,
  useToast,
} from "../../components/ui";

const TIME_ZONES = [
  "Asia/Seoul",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Kolkata",
  "Asia/Almaty",
  "Europe/Moscow",
  "Europe/Berlin",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
];

export function SettingsTab() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery({ queryKey: ["admin", "settings"], queryFn: fetchAdminSettings });
  const [timeZone, setTimeZone] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings.data) {
      setTimeZone(settings.data.timeZone);
      setAnnouncement(settings.data.announcement);
    }
  }, [settings.data]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await saveAdminSettings({ timeZone, announcement: announcement.trim() });
      queryClient.invalidateQueries({ queryKey: ["admin", "settings"] });
      queryClient.invalidateQueries({ queryKey: ["settings"] }); // public settings: banner + times
      toast.success("Settings saved");
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (settings.isPending) return <LoadingBlock />;
  if (settings.error) return <ErrorBox error={settings.error} />;

  const zones = TIME_ZONES.includes(timeZone) ? TIME_ZONES : [timeZone, ...TIME_ZONES];

  return (
    <Card className="max-w-xl">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <SelectField
          label="Time zone"
          required
          value={timeZone}
          onChange={(e) => setTimeZone(e.target.value)}
          error={errors.timeZone}
          hint="All dates and times in the app are shown in this time zone."
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replace("_", " ")}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Announcement banner"
          value={announcement}
          onChange={(e) => setAnnouncement(e.target.value)}
          error={errors.announcement}
          maxLength={200}
          placeholder="e.g. Maintenance on Sunday 2-3 AM"
          hint="Shown at the top of every page. Leave empty to hide it."
        />
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>
            Save settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
