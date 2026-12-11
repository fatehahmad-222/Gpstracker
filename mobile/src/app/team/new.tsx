import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Check, Copy, Mail, ShieldCheck, UserPlus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Share, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader, ScreenScroll } from "@/components/ui/screen";
import { Segmented } from "@/components/ui/segmented";
import { TextField } from "@/components/ui/text-field";
import { ApiError, apiRequest, errorMessage } from "@/lib/api";
import { QUERY_KEYS } from "@/lib/constants";
import { cn } from "@/lib/cn";
import { companyToday } from "@/lib/format";
import { useApp } from "@/providers/app-provider";

type OrgRow = { id: string; name: string; department_id?: string | null; is_active?: boolean };
type Geofence = { id: string; name: string; type?: string; is_active?: boolean };
type EmployeeRow = { id: string; name: string; emp_code: string; email?: string | null };

const genders = [
  { key: "male", label: "Male" },
  { key: "female", label: "Female" },
  { key: "other", label: "Other" },
];

const loginModes = [
  { key: "invite", label: "Invite" },
  { key: "password", label: "Temp password" },
  { key: "none", label: "No account" },
];

function normalizeCnic(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function isEmail(value: string) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

export default function NewEmployeeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { bootstrap, isAdmin } = useApp();
  const today = companyToday(bootstrap?.company.timezone);

  const [name, setName] = useState("");
  const [empCode, setEmpCode] = useState("");
  const [gender, setGender] = useState("male");
  const [cnic, setCnic] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [hireDate, setHireDate] = useState(today);
  const [departmentId, setDepartmentId] = useState("");
  const [designationId, setDesignationId] = useState("");
  const [shiftStart, setShiftStart] = useState("09:00");
  const [shiftEnd, setShiftEnd] = useState("17:00");
  const [basicSalary, setBasicSalary] = useState("");
  const [geofencingEnabled, setGeofencingEnabled] = useState(false);
  const [trackingConsent, setTrackingConsent] = useState(false);
  const [selectedGeofences, setSelectedGeofences] = useState<string[]>([]);
  const [attendanceSource, setAttendanceSource] = useState("GPS APP");
  const [loginMode, setLoginMode] = useState("invite");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    employee: EmployeeRow;
    temporaryPassword?: string | null;
    inviteLink?: string | null;
    emailed?: boolean;
    loginError?: string | null;
  } | null>(null);
  const [ack, setAck] = useState(false);

  const depts = useQuery({
    queryKey: ["org-units", "departments"],
    queryFn: () => apiRequest<{ rows: OrgRow[] }>("/api/monitor/org-units?kind=departments"),
    enabled: isAdmin,
  });
  const titles = useQuery({
    queryKey: ["org-units", "designations"],
    queryFn: () => apiRequest<{ rows: OrgRow[] }>("/api/monitor/org-units?kind=designations"),
    enabled: isAdmin,
  });
  const fences = useQuery({
    queryKey: ["geofences", "picker"],
    queryFn: () => apiRequest<{ rows: Geofence[] }>("/api/monitor/geofences?page_size=200"),
    enabled: isAdmin,
  });

  const departments = (depts.data?.rows || []).filter((r) => r.is_active !== false);
  const designations = useMemo(
    () => (titles.data?.rows || []).filter((r) => r.is_active !== false && (!departmentId || r.department_id === departmentId)),
    [titles.data?.rows, departmentId]
  );
  const geofences = (fences.data?.rows || []).filter((r) => r.is_active !== false);

  const setField = (key: string, value: string) => {
    setFields((prev) => (prev[key] ? { ...prev, [key]: "" } : prev));
    if (key === "name") setName(value);
    if (key === "emp_code") setEmpCode(value);
    if (key === "cnic") setCnic(normalizeCnic(value));
    if (key === "contact_no") setPhone(value);
    if (key === "email") setEmail(value);
    if (key === "hire_date") setHireDate(value);
    if (key === "shift_start") setShiftStart(value);
    if (key === "shift_end") setShiftEnd(value);
    if (key === "basic_salary") setBasicSalary(value);
    if (key === "attendance_source") setAttendanceSource(value);
  };

  const toggleFence = (id: string) => {
    setSelectedGeofences((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
    setFields((prev) => (prev.geofence_ids ? { ...prev, geofence_ids: "" } : prev));
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        emp_code: empCode.trim(),
        name: name.trim(),
        father_husband_name: "",
        dob: "",
        gender,
        marital_status: "",
        cnic: cnic.trim(),
        contact_no: phone.trim(),
        email: email.trim(),
        address: "",
        hire_date: hireDate.trim(),
        education: "",
        department_id: departmentId,
        designation_id: designationId,
        last_job_history: "",
        shift_start: shiftStart.trim(),
        shift_end: shiftEnd.trim(),
        overnight_approved: false,
        basic_salary: basicSalary === "" ? 0 : Number(basicSalary),
        payment_method: "",
        late_deduction: false,
        overtime_allowed: true,
        absent_deduction: false,
        wht_tax: false,
        geofencing_enabled: geofencingEnabled,
        geofence_ids: geofencingEnabled ? selectedGeofences : [],
        attendance_source: attendanceSource.trim() || "GPS APP",
        photo_url: "",
        tracking_consent: trackingConsent,
      };

      const created = await apiRequest<{ employee: EmployeeRow }>("/api/monitor/employees", {
        method: "POST",
        body: payload,
      });

      let login: any = null;
      let loginError: string | null = null;
      if (loginMode !== "none" && created.employee?.id) {
        try {
          login = await apiRequest("/api/employees", {
            method: "POST",
            body: {
              mode: loginMode,
              employee_id: created.employee.id,
              full_name: payload.name,
              email: payload.email,
              phone: payload.contact_no,
            },
          });
        } catch (err) {
          loginError = errorMessage(err);
        }
      }

      return { employee: created.employee, login, loginError };
    },
    onSuccess: async ({ employee, login, loginError }) => {
      await queryClient.invalidateQueries({ queryKey: ["team"] });
      const secret = login?.temporary_password || (login?.emailed === false && login?.invite_link);
      if (loginError || secret) {
        setResult({
          employee,
          temporaryPassword: login?.temporary_password || null,
          inviteLink: login?.emailed === false ? login?.invite_link || null : null,
          emailed: login?.emailed,
          loginError,
        });
      } else {
        router.replace("/(tabs)/team");
      }
    },
    onError: (err) => {
      setFormError(errorMessage(err));
      if (err instanceof ApiError && err.fields) setFields(err.fields);
    },
  });

  const validate = () => {
    const next: Record<string, string> = {};
    if (!empCode.trim()) next.emp_code = "Employee ID is required";
    if (name.trim().length < 2) next.name = "Employee name is required";
    if (!/^\d{5}-\d{7}-\d$/.test(cnic.trim())) next.cnic = "Use CNIC format 12345-1234567-1";
    if (phone.replace(/\D/g, "").length < 10) next.contact_no = "Enter a valid phone number";
    if (!isEmail(email)) next.email = "Enter a valid email address";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate.trim())) next.hire_date = "Use YYYY-MM-DD";
    if (hireDate > today) next.hire_date = "Future dates are disabled";
    if (!departmentId) next.department_id = "Select a department";
    if (!designationId) next.designation_id = "Select a job title";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(shiftStart.trim())) next.shift_start = "Use HH:MM";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(shiftEnd.trim())) next.shift_end = "Use HH:MM";
    if (shiftStart === shiftEnd) next.shift_end = "Shift end must differ from shift start";
    const salary = Number(basicSalary);
    if (basicSalary === "" || !Number.isFinite(salary) || salary < 0) next.basic_salary = "Enter a valid amount";
    if (geofencingEnabled && selectedGeofences.length === 0) next.geofence_ids = "Assign at least one location, or turn geofencing off";
    if (loginMode !== "none" && !isEmail(email)) next.email = "Email is required for a sign-in account";
    setFields(next);
    return Object.keys(next).length === 0;
  };

  const submit = () => {
    setFormError(null);
    if (!validate()) return;
    mutation.mutate();
  };

  const copy = async (value?: string | null) => {
    if (!value) return;
    try {
      await Share.share({ message: value });
    } catch {
      Alert.alert("Copy manually", value);
    }
  };

  if (!isAdmin) {
    return (
      <ScreenScroll>
        <PageHeader title="Add employee" back />
        <Card className="p-5"><AppText variant="muted">Admins only.</AppText></Card>
      </ScreenScroll>
    );
  }

  if (result) {
    const secret = result.temporaryPassword || result.inviteLink;
    return (
      <ScreenScroll>
        <PageHeader eyebrow="People" title="Employee added" back />
        <Card className="gap-4 p-5">
          <View className="flex-row items-center gap-2">
            <View className="h-10 w-10 items-center justify-center rounded-2xl bg-ok/12">
              <Check size={18} color="#34D399" />
            </View>
            <View className="flex-1">
              <AppText className="font-semibold">{result.employee.name}</AppText>
              <AppText variant="small">{result.employee.emp_code} was added to the directory.</AppText>
            </View>
          </View>

          {result.loginError ? (
            <View className="rounded-2xl border border-warn/40 bg-warn/10 p-3">
              <AppText className="text-[12px] font-semibold text-warn">Sign-in account not created</AppText>
              <AppText className="mt-1 text-[12px] text-ink-dim">{result.loginError}</AppText>
              <AppText className="mt-2 text-[12px] text-ink-dim">The employee record was saved. You can create a sign-in account from the web console.</AppText>
            </View>
          ) : null}

          {result.temporaryPassword ? (
            <SecretBox label="Temporary password" value={result.temporaryPassword} hint="Share this securely. It cannot be shown again." onCopy={() => copy(result.temporaryPassword)} />
          ) : null}

          {result.inviteLink ? (
            <SecretBox label="Invite link" value={result.inviteLink} hint={result.emailed === false ? "Automatic email is not configured. Share this link." : "Share this one-time link."} onCopy={() => copy(result.inviteLink)} />
          ) : null}

          {secret ? (
            <Pressable onPress={() => setAck((v) => !v)} className="flex-row items-start gap-3 rounded-2xl border border-line bg-canvas px-3 py-3">
              <View className={cn("mt-0.5 h-5 w-5 items-center justify-center rounded-md border", ack ? "border-brand bg-brand" : "border-line bg-surface")}>
                {ack ? <Check size={12} color="#fff" /> : null}
              </View>
              <AppText className="flex-1 text-[12px] text-ink-dim">I have copied the sign-in details.</AppText>
            </Pressable>
          ) : null}

          <Button onPress={() => router.replace("/(tabs)/team")} disabled={Boolean(secret) && !ack}>
            Done
          </Button>
        </Card>
      </ScreenScroll>
    );
  }

  return (
    <ScreenScroll>
      <PageHeader eyebrow="People" title="Add employee" subtitle="Create the employee record and sign-in access." back />

      <Card className="gap-4 p-5">
        <AppText variant="label">Basic details</AppText>
        <TextField label="Employee ID *" value={empCode} onChangeText={(v) => setField("emp_code", v)} placeholder="EMP-001" autoCapitalize="characters" error={fields.emp_code} />
        <TextField label="Full name *" value={name} onChangeText={(v) => setField("name", v)} placeholder="Full name" error={fields.name} />
        <View>
          <AppText variant="label" className="mb-2">Gender *</AppText>
          <Segmented options={genders} value={gender} onChange={setGender} scroll={false} />
          {fields.gender ? <AppText className="mt-1 text-[12px] text-danger">{fields.gender}</AppText> : null}
        </View>
        <TextField label="CNIC *" value={cnic} onChangeText={(v) => setField("cnic", v)} placeholder="12345-1234567-1" keyboardType="number-pad" error={fields.cnic} />
        <TextField label="Phone *" value={phone} onChangeText={(v) => setField("contact_no", v)} placeholder="03xx xxxxxxx" keyboardType="phone-pad" error={fields.contact_no} />
        <TextField label="Email *" value={email} onChangeText={(v) => setField("email", v)} placeholder="name@company.com" autoCapitalize="none" keyboardType="email-address" error={fields.email} />
        <TextField label="Hire date *" value={hireDate} onChangeText={(v) => setField("hire_date", v)} placeholder="YYYY-MM-DD" autoCapitalize="none" error={fields.hire_date} />
      </Card>

      <Card className="mt-3 gap-4 p-5">
        <AppText variant="label">Job details</AppText>
        <PickerField label="Department *" value={departmentId} error={fields.department_id} placeholder={depts.isLoading ? "Loading..." : "Select department"} options={departments} onSelect={(id) => { setDepartmentId(id); setDesignationId(""); setFields((p) => ({ ...p, department_id: "", designation_id: "" })); }} />
        <PickerField label="Job title *" value={designationId} error={fields.designation_id} placeholder={!departmentId ? "Select department first" : "Select job title"} options={designations} onSelect={(id) => { setDesignationId(id); setFields((p) => ({ ...p, designation_id: "" })); }} disabled={!departmentId} />
        <View className="flex-row gap-3">
          <TextField label="Shift start *" value={shiftStart} onChangeText={(v) => setField("shift_start", v)} placeholder="09:00" autoCapitalize="none" error={fields.shift_start} className="flex-1" />
          <TextField label="Shift end *" value={shiftEnd} onChangeText={(v) => setField("shift_end", v)} placeholder="17:00" autoCapitalize="none" error={fields.shift_end} className="flex-1" />
        </View>
        <TextField label="Basic salary *" value={basicSalary} onChangeText={(v) => setField("basic_salary", v)} placeholder="0" keyboardType="numeric" error={fields.basic_salary} />
        <TextField label="Attendance source" value={attendanceSource} onChangeText={(v) => setField("attendance_source", v)} placeholder="GPS APP" autoCapitalize="characters" />
      </Card>

      <Card className="mt-3 gap-4 p-5">
        <AppText variant="label">Tracking & access</AppText>
        <ToggleRow label="Geo-fencing enabled" value={geofencingEnabled} onChange={(v) => { setGeofencingEnabled(v); if (!v) setSelectedGeofences([]); setFields((p) => ({ ...p, geofence_ids: "" })); }} />
        {geofencingEnabled ? (
          <View>
            <AppText variant="small" className="mb-2">Assigned locations *</AppText>
            <View className="flex-row flex-wrap gap-2">
              {geofences.length ? geofences.map((fence) => {
                const active = selectedGeofences.includes(fence.id);
                return (
                  <Pressable key={fence.id} onPress={() => toggleFence(fence.id)} className={cn("rounded-full border px-3 py-2", active ? "border-brand bg-brand/15" : "border-line bg-surface")}>
                    <AppText className={cn("text-[12px]", active ? "text-brand font-semibold" : "text-ink-dim")}>{fence.name}</AppText>
                  </Pressable>
                );
              }) : <AppText variant="small">No locations found. Create geofences in web console first.</AppText>}
            </View>
            {fields.geofence_ids ? <AppText className="mt-1 text-[12px] text-danger">{fields.geofence_ids}</AppText> : null}
          </View>
        ) : null}
        <ToggleRow label="Tracking consent recorded" value={trackingConsent} onChange={setTrackingConsent} />

        <View>
          <AppText variant="label" className="mb-2">Sign-in account</AppText>
          <Segmented options={loginModes} value={loginMode} onChange={setLoginMode} scroll={false} />
          <View className="mt-2 flex-row items-start gap-2">
            <Mail size={13} color="#8FA6C0" />
            <AppText variant="small" className="flex-1">
              {loginMode === "none"
                ? "You can add a sign-in account later from web console."
                : loginMode === "invite"
                  ? "Creates a Supabase invite link for this email. If email delivery is not configured, the link will be shown to copy."
                  : "Creates the account with a generated temporary password shown after save."}
            </AppText>
          </View>
        </View>
      </Card>

      {formError ? (
        <View className="mt-3 rounded-2xl border border-danger/35 bg-danger/10 px-4 py-3">
          <AppText className="text-[12px] text-danger">{formError}</AppText>
        </View>
      ) : null}

      <View className="mt-4 gap-3 pb-6">
        <Button onPress={submit} loading={mutation.isPending} leftIcon={<UserPlus size={16} color="#fff" />}>
          Add employee
        </Button>
        <Button variant="secondary" onPress={() => router.back()} disabled={mutation.isPending}>
          Cancel
        </Button>
      </View>
    </ScreenScroll>
  );
}

function PickerField({
  label,
  value,
  options,
  placeholder,
  onSelect,
  error,
  disabled,
}: {
  label: string;
  value: string;
  options: OrgRow[];
  placeholder: string;
  onSelect: (id: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.id === value);
  return (
    <View className="gap-2">
      <AppText variant="label">{label}</AppText>
      <Pressable
        disabled={disabled}
        onPress={() => setOpen((v) => !v)}
        className={cn("rounded-2xl border bg-surface px-4 py-3.5", error ? "border-danger/60" : "border-line", disabled && "opacity-50")}
      >
        <AppText className={cn("text-[15px]", selected ? "text-ink" : "text-faint")}>{selected?.name || placeholder}</AppText>
      </Pressable>
      {open && !disabled ? (
        <View className="max-h-48 rounded-2xl border border-line bg-raised p-1">
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {options.length ? options.map((option) => {
              const active = option.id === value;
              return (
                <Pressable key={option.id} onPress={() => { onSelect(option.id); setOpen(false); }} className={cn("rounded-xl px-3 py-3", active ? "bg-brand/12" : "") }>
                  <AppText className={cn("text-[14px]", active ? "text-brand font-semibold" : "text-ink")}>{option.name}</AppText>
                </Pressable>
              );
            }) : <AppText variant="small" className="px-3 py-3">No options available.</AppText>}
          </ScrollView>
        </View>
      ) : null}
      {error ? <AppText className="text-[12px] text-danger">{error}</AppText> : null}
    </View>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} className="flex-row items-center justify-between rounded-2xl border border-line bg-canvas px-4 py-3">
      <View className="flex-row items-center gap-2">
        <ShieldCheck size={15} color={value ? "#34D399" : "#8FA6C0"} />
        <AppText className="text-[13px] text-ink">{label}</AppText>
      </View>
      <Badge label={value ? "On" : "Off"} tone={value ? "ok" : "neutral"} />
    </Pressable>
  );
}

function SecretBox({ label, value, hint, onCopy }: { label: string; value: string; hint: string; onCopy: () => void }) {
  return (
    <View className="rounded-2xl border border-warn/30 bg-warn/10 p-3">
      <AppText className="text-[11px] font-semibold uppercase tracking-[1px] text-warn">{label}</AppText>
      <View className="mt-2 rounded-xl bg-canvas px-3 py-3">
        <AppText className="font-mono text-[12px] text-ink" selectable>{value}</AppText>
      </View>
      <AppText className="mt-2 text-[11px] text-ink-dim">{hint}</AppText>
      <Button variant="secondary" size="sm" className="mt-3" onPress={onCopy} leftIcon={<Copy size={14} color="#E8F1FB" />}>
        Copy
      </Button>
    </View>
  );
}
