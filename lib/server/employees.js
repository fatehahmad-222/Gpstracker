import { hashAppPassword } from "@/lib/monitor/password";
import { toEmployeeRow } from "@/lib/monitor/employee-mapper";

/**
 * Employee CRUD for the monitor module (spec 5).
 *
 * The `employees` table has far more columns than the form shows, and several of
 * them store a different representation from the one the user types (shift times
 * are minutes-from-midnight in the column, "HH:MM" in the form; the phone is
 * `phone`, not `contact_no`). All of that translation lives here so the route
 * handlers stay thin and the mapping is testable without a database.
 */

export const EMPLOYEE_SELECT = [
  "id",
  "emp_code",
  "name",
  "father_husband_name",
  "dob",
  "gender",
  "marital_status",
  "cnic",
  "phone",
  "email",
  "address",
  "hire_date",
  "education",
  "department_id",
  "designation_id",
  "last_job_history",
  "shift_start",
  "shift_end",
  "basic_salary",
  "payment_method",
  "late_deduction",
  "overtime_allowed",
  "absent_deduction",
  "wht_tax",
  "geofencing_enabled",
  "attendance_source",
  "photo_url",
  "tracking_consent",
  "status",
  "deleted_at",
  "created_at",
].join(", ");

/** Fields the list screen never needs; the app password hash must not leak. */
export const EMPLOYEE_SUMMARY_SELECT = [
  "id",
  "emp_code",
  "name",
  // Not client-writable (it is in the denylist below), but the console needs to
  // read it to tell a person who has a sign-in account from one who does not --
  // `profiles` and `employees` are keyed differently, so this is the only join.
  "profile_id",
  "phone",
  "email",
  "photo_url",
  "department_id",
  "designation_id",
  "shift_start",
  "shift_end",
  "basic_salary",
  "geofencing_enabled",
  "tracking_consent",
  "attendance_source",
  "status",
  "deleted_at",
  "created_at",
].join(", ");

export function midnightToTime(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Strip the columns a client must never be able to set directly.
 *
 * `overnight_approved` is a form concept that the mapper derives from the shift
 * times; there is no such column, so it must never reach an insert or update.
 */
const CLIENT_CONTROLLED = new Set([
  "id",
  "company_id",
  "profile_id",
  "deleted_at",
  "created_at",
  "overnight_approved",
]);

function sanitiseRow(row) {
  const clean = { ...row };
  for (const key of CLIENT_CONTROLLED) delete clean[key];
  return clean;
}

/**
 * Create an employee plus their geofence assignments.
 *
 * Sign-in now lives in Supabase Auth (`profiles`), so no app password is
 * generated here any more. The legacy `app_password_hash` column is only written
 * when a caller explicitly supplies one.
 *
 * The two writes are not in a transaction (PostgREST has no multi-statement
 * transaction), so the geofence insert is best-effort and reports how many were
 * linked; the employee row itself is the record that must succeed.
 */
export async function createEmployee(supabase, { companyId, values, appPassword }) {
  const row = sanitiseRow(toEmployeeRow(values));

  if (appPassword) row.app_password_hash = hashAppPassword(appPassword);

  const { data, error } = await supabase
    .from("employees")
    .insert({ ...row, company_id: companyId })
    .select(EMPLOYEE_SELECT)
    .single();

  if (error) throw error;

  const linked = await syncGeofences(supabase, {
    companyId,
    employeeId: data.id,
    geofenceIds: values.geofence_ids || [],
  });

  return { employee: data, geofencesLinked: linked, generatedPassword: null };
}

/** Patch an employee. Omitted fields are left untouched. */
export async function updateEmployee(supabase, { companyId, id, values, geofenceIds, appPassword }) {
  const row = sanitiseRow(toEmployeeRow(values));
  if (appPassword) row.app_password_hash = hashAppPassword(appPassword);

  const { data, error } = await supabase
    .from("employees")
    .update(row)
    .eq("id", id)
    .eq("company_id", companyId)
    .select(EMPLOYEE_SELECT)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  if (Array.isArray(geofenceIds)) {
    await syncGeofences(supabase, { companyId, employeeId: id, geofenceIds });
  }

  return data;
}

/**
 * Replace an employee's geofence assignments.
 *
 * The `eq` filters are what keep PostgREST from rejecting a delete without a
 * target. Do not add `.neq("employee_id", null)`: PostgREST treats `null` as
 * the literal string "null", which fails the uuid comparison.
 */
export async function syncGeofences(supabase, { companyId, employeeId, geofenceIds }) {
  const { error: clearError } = await supabase
    .from("employee_geofences")
    .delete()
    .eq("employee_id", employeeId)
    .eq("company_id", companyId);

  if (clearError) throw clearError;

  const ids = [...new Set(geofenceIds.filter(Boolean))];
  if (!ids.length) return 0;

  const { error } = await supabase
    .from("employee_geofences")
    .insert(ids.map((geofenceId) => ({ company_id: companyId, employee_id: employeeId, geofence_id: geofenceId })));

  if (error) throw error;
  return ids.length;
}

export async function listEmployeeGeofences(supabase, { companyId, employeeId }) {
  const { data, error } = await supabase
    .from("employee_geofences")
    .select("geofence_id")
    .eq("company_id", companyId)
    .eq("employee_id", employeeId);

  if (error) throw error;
  return (data || []).map((r) => r.geofence_id);
}

/**
 * Permanently delete an employee and their employee-owned records.
 *
 * Employee child rows are removed by FK ON DELETE CASCADE. The linked
 * Supabase Auth user (when present) is removed separately so sign-in is gone.
 */
export async function deleteEmployee(supabase, { companyId, id, admin }) {
  const { data: existing, error: readError } = await supabase
    .from("employees")
    .select("id, name, emp_code, profile_id")
    .eq("id", id)
    .eq("company_id", companyId)
    .maybeSingle();

  if (readError) throw readError;
  if (!existing) return null;

  const { data, error } = await supabase
    .from("employees")
    .delete()
    .eq("id", id)
    .eq("company_id", companyId)
    .select("id, name, emp_code, profile_id")
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  let authDeleted = false;
  let authDeleteError = null;
  if (data.profile_id) {
    if (!admin?.auth?.admin?.deleteUser) {
      authDeleteError = "Admin client unavailable; sign-in account was not removed.";
    } else {
      const { error: authError } = await admin.auth.admin.deleteUser(data.profile_id);
      if (authError) {
        authDeleteError = authError.message || "Could not remove the sign-in account.";
      } else {
        authDeleted = true;
      }
    }
  }

  return { employee: data, authDeleted, authDeleteError };
}

/** Set or reset the tracker app password. The plaintext is never stored. */
export async function setAppPassword(supabase, { companyId, id, password }) {
  const { data, error } = await supabase
    .from("employees")
    .update({ app_password_hash: hashAppPassword(password) })
    .eq("id", id)
    .eq("company_id", companyId)
    .select("id, name, emp_code")
    .maybeSingle();

  if (error) throw error;
  return data;
}

/**
 * Search employees for the list screen.
 *
 * Archived employees are excluded unless explicitly requested, and the free-text
 * term is sanitised before it reaches a PostgREST `or()` filter.
 */
export async function listEmployees(supabase, {
  companyId,
  departmentId,
  designationId,
  status,
  search,
  geofencing,
  includeArchived = false,
  from,
  to,
  count = "exact",
}) {
  let query = supabase
    .from("employees")
    .select(EMPLOYEE_SUMMARY_SELECT, { count })
    .eq("company_id", companyId);

  if (!includeArchived) query = query.is("deleted_at", null);
  if (departmentId) query = query.eq("department_id", departmentId);
  if (designationId) query = query.eq("designation_id", designationId);
  if (status === "active" || status === "inactive") query = query.eq("status", status);
  if (geofencing === "on") query = query.eq("geofencing_enabled", true);
  if (geofencing === "off") query = query.eq("geofencing_enabled", false);
  if (search) {
    const term = `"${String(search).replace(/["\\%,()]/g, " ")}"`;
    query = query.or(`name.ilike.%${term}%,emp_code.ilike.%${term}%,phone.ilike.%${term}%`);
  }

  const { data, error, count: total } = await query
    .order("name", { ascending: true })
    .range(from, to);

  if (error) throw error;
  return { rows: data || [], total: total ?? (data || []).length };
}

/** Resolve department / designation / geofence names for the list view. */
export async function withEmployeeLabels(supabase, { companyId, rows }) {
  const ids = (key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))];

  const [departments, designations] = await Promise.all([
    ids("department_id").length
      ? supabase.from("departments").select("id, name").in("id", ids("department_id")).eq("company_id", companyId)
      : Promise.resolve({ data: [] }),
    ids("designation_id").length
      ? supabase.from("designations").select("id, name").in("id", ids("designation_id")).eq("company_id", companyId)
      : Promise.resolve({ data: [] }),
  ]);

  const deptNames = Object.fromEntries((departments.data || []).map((d) => [d.id, d.name]));
  const titleNames = Object.fromEntries((designations.data || []).map((d) => [d.id, d.name]));

  return rows.map((row) => ({
    ...row,
    department_name: deptNames[row.department_id] || null,
    designation_name: titleNames[row.designation_id] || null,
    shift_label: `${midnightToTime(row.shift_start)}-${midnightToTime(row.shift_end)}`,
    is_archived: Boolean(row.deleted_at),
  }));
}
