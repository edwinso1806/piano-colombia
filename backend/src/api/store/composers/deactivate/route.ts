import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deactivateComposerAccount } from "../../../../lib/composer-deactivation-service"
import { COMPOSER_SELF_DEACTIVATION_REASONS } from "../../../../lib/composer-deactivation-reasons"

export const AUTHENTICATE = false

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  return res.status(200).json({
    success: true,
    reasons: COMPOSER_SELF_DEACTIVATION_REASONS,
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { id, email, reason_code, reason_detail } = (req.body as any) || {}

  if (!id && !email) {
    return res.status(400).json({
      success: false,
      message: "Se requiere el 'id' o 'email' del compositor para dar de baja la cuenta.",
    })
  }

  const result = await deactivateComposerAccount({
    req,
    actor: "composer",
    composerId: id,
    composerEmail: email,
    actorEmail: email,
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
