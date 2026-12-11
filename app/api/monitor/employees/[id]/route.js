import { requireContext, badRequest } from "@/lib/server/monitorClient";
import { readJson, validate, dbErrorResponse, writeAudit, ok, notFound } from "@/lib/server/api";
import { employeeFormSchema } from "@/lib/monitor/validation";
import { createAdminClient } from "@/lib/supabaseAdmin";
import {
  EMPLOYEE_SELECT,
  updateEmployee,
  deleteEmployee,
  listEmployeeGeofences,
  withEmployeeLabels,
} from "@/lib/server/employees";

export const dynamic = "force-dynamic";

/** GET /api/monitor/employees/[id] — the full record for the edit form. */
export async function GET(request, { params }) {
  const ctx = await requireContext();
  if (ctx.response) return ctx.response;

  const { id } = await params;

  try {
    const { data, error } = await ctx.supabase
      .from("employees")
      .select(EMPLOYEE_SELECT)
      .eq("id", id)
      .eq("company_id", ctx.companyId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return notFound("Employee not found");

    const geofenceIds = await listEmployeeGeofences(ctx.supabase, {
      companyId: ctx.companyId,
      employeeId: id,
    });

    const [row] = await withEmployeeLabels(ctx.supabase, {
      companyId: ctx.companyId,
      rows: [data],
    });

    return ok({ employee: row, geofenceIds });
  } catch (error) {
    return dbErrorResponse(error, "Could not load this employee");
  }
}

/** PATCH /api/monitor/employees/[id] */
export async function PATCH(request, { params }) {
  const ctx = await requireContext({ write: true });
  if (ctx.response) return ctx.response;

  const { id } = await params;
  const body = await readJson(request);
  const parsed = validate(employeeFormSchema, body);
  if (!parsed.ok) return parsed.response;

  const { app_password: appPassword, geofence_ids: geofenceIds, ...values } = parsed.data;

  const empCode = String(values.emp_code ?? "").trim();
  if (empCode) {
    const { data: existing, error: duplicateError } = await ctx.supabase
      .from("employees")
      .select("id")
      .eq("company_id", ctx.companyId)
      .eq("emp_code", empCode)
      .neq("id", id)
      .maybeSingle();

    if (duplicateError) {
      return dbErrorResponse(duplicateError, "Could not check for an existing employee");
    }
    if (existing) {
      return badRequest(
        "This employee already exists.",
        { emp_code: "This employee already exists." }
      );
    }
  }

  try {
    const employee = await updateEmployee(ctx.supabase, {
      companyId: ctx.companyId,
      id,
      values,
      geofenceIds,
      appPassword,
    });

    if (!employee) return notFound("Employee not found");

    await writeAudit(ctx.supabase, {
      companyId: ctx.companyId,
      actor: { id: ctx.profile.id, email: ctx.user.email },
      action: "update",
      entityType: "employee",
      entityId: id,
      summary: `Updated employee ${employee.emp_code} (${employee.name})`,
      meta: { appPasswordSet: Boolean(appPassword), geofencesLinked: geofenceIds?.length ?? null },
    });

    return ok({ employee });
  } catch (error) {
    return dbErrorResponse(error, "Could not save this employee");
  }
}

/**
 * DELETE /api/monitor/employees/[id]
 *
 * Permanently deletes the employee record from the database. Employee-owned rows
 * are removed by foreign-key cascades; the linked Supabase Auth user is removed
 * when present so sign-in access is also gone.
 */
export async function DELETE(_request, { params }) {
  const ctx = await requireContext({ write: true });
  if (ctx.response) return ctx.response;

  const { id } = await params;

  try {
    const result = await deleteEmployee(ctx.supabase, {
      companyId: ctx.companyId,
      id,
      admin: createAdminClient(),
    });

    if (!result) return notFound("Employee not found");

    const { employee, authDeleted, authDeleteError } = result;

    await writeAudit(ctx.supabase, {
      companyId: ctx.companyId,
      actor: { id: ctx.profile.id, email: ctx.user.email },
      action: "delete",
      entityType: "employee",
      entityId: id,
      summary: `Deleted employee ${employee.emp_code} (${employee.name})`,
      meta: { profile_id: employee.profile_id, authDeleted, authDeleteError },
    });

    return ok({ deleted: true, employee, authDeleted, authDeleteError });
  } catch (error) {
    return dbErrorResponse(error, "Could not delete this employee");
  }
}