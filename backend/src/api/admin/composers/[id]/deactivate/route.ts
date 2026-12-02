import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deactivateComposerAccount } from "../../../../../lib/composer-deactivation-service"

export const AUTHENTICATE = false

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { id } = req.params
  const { reason_code, reason_detail, admin_email } = (req.body as any) || {}

  const result = await deactivateComposerAccount({
    req,
    actor: "admin",
    composerId: id,
    actorEmail: admin_email || null,
    reasonCode: reason_code || "",
    reasonDetail: reason_detail || null,
  })

  if (!result.ok) {
    return res.status(result.status).json({
      success: false,
      message: result.message,
      error: (result as any).error,
    })
  }

  return res.status(200).json({
    success: true,
    composer: result.composer,
    scores_archived_count: result.scores_archived_count,
    purchased_licenses_preserved: result.purchased_licenses_preserved,
    message: result.message,
  })
}
