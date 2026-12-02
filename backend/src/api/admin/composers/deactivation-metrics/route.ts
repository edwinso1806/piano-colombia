import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"
import { connectPgClient, ensureScoreSchema } from "../../../../lib/score-db-helper"
import {
  COMPOSER_SELF_DEACTIVATION_REASONS,
  ADMIN_DEACTIVATION_REASONS,
} from "../../../../lib/composer-deactivation-reasons"

export const AUTHENTICATE = false

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate")
  let client: Client | null = null
  try {
    client = await connectPgClient()
    await ensureScoreSchema(client)

    const [totalsRes, byReasonRes, recentRes, activeDeactivatedRes] = await Promise.all([
      client.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE deactivated_by = 'composer')::int AS by_composer,
          COUNT(*) FILTER (WHERE deactivated_by = 'admin')::int AS by_admin,
          COALESCE(SUM(scores_archived_count), 0)::int AS total_scores_archived,
          COALESCE(SUM(purchased_licenses_preserved), 0)::int AS total_licenses_preserved
        FROM composer_deactivation_log;
      `),
      client.query(`
        SELECT
          reason_code,
          MAX(reason_label) AS reason_label,
          COUNT(*)::int AS count,
          COUNT(*) FILTER (WHERE deactivated_by = 'composer')::int AS by_composer,
          COUNT(*) FILTER (WHERE deactivated_by = 'admin')::int AS by_admin
        FROM composer_deactivation_log
        GROUP BY reason_code
        ORDER BY count DESC, reason_code ASC;
      `),
      client.query(`
        SELECT
          id, composer_id, composer_name, composer_email,
          reason_code, reason_label, reason_detail,
          deactivated_by, deactivated_by_email,
          scores_archived_count, purchased_licenses_preserved, created_at
        FROM composer_deactivation_log
        ORDER BY created_at DESC
        LIMIT 30;
      `),
      client.query(`
        SELECT COUNT(*)::int AS currently_deactivated
        FROM composer
        WHERE status = 'DEACTIVATED';
      `),
    ])

    const totals = totalsRes.rows[0] || {
      total: 0,
      by_composer: 0,
      by_admin: 0,
      total_scores_archived: 0,
      total_licenses_preserved: 0,
    }
    const totalCount = Number(totals.total) || 0

    const byReason = byReasonRes.rows.map((r: any) => ({
      reason_code: r.reason_code,
      reason_label: r.reason_label,
      count: Number(r.count) || 0,
      percentage: totalCount > 0 ? Math.round(((Number(r.count) || 0) / totalCount) * 100) : 0,
      by_composer: Number(r.by_composer) || 0,
      by_admin: Number(r.by_admin) || 0,
    }))

    const otherDetails = recentRes.rows
      .filter((r: any) => r.reason_code === "OTHER" || (r.reason_detail && String(r.reason_detail).trim()))
      .map((r: any) => ({
        id: r.id,
        composer_name: r.composer_name,
        composer_email: r.composer_email,
        reason_code: r.reason_code,
        reason_label: r.reason_label,
        reason_detail: r.reason_detail,
        deactivated_by: r.deactivated_by,
        created_at: r.created_at,
      }))

    return res.status(200).json({
      success: true,
      summary: {
        total_deactivations: totalCount,
        currently_deactivated: Number(activeDeactivatedRes.rows[0]?.currently_deactivated) || 0,
        by_composer: Number(totals.by_composer) || 0,
        by_admin: Number(totals.by_admin) || 0,
        total_scores_archived: Number(totals.total_scores_archived) || 0,
        total_licenses_preserved: Number(totals.total_licenses_preserved) || 0,
      },
      by_reason: byReason,
      other_details: otherDetails,
      recent_logs: recentRes.rows,
      reason_catalog: {
        composer: COMPOSER_SELF_DEACTIVATION_REASONS,
        admin: ADMIN_DEACTIVATION_REASONS,
      },
    })
  } catch (error: any) {
    console.error("❌ Error en GET /admin/composers/deactivation-metrics:", error)
    return res.status(500).json({
      success: false,
      message: "Error al consultar métricas de bajas de compositores",
      error: error.message,
    })
  } finally {
    if (client) await client.end().catch(() => {})
  }
}
