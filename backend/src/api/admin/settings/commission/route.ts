import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"

export const AUTHENTICATE = false

function getPgClient() {
  return new Client({
    connectionString: process.env.DATABASE_URL || "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db"
  })
}

// 1. GET: Consultar comisión general y lista de compositores con su comisión individual
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const client = getPgClient()
  try {
    await client.connect()

    // Auto-migración defensiva de columnas y tabla de configuración
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        key text PRIMARY KEY,
        value text,
        updated_at timestamptz DEFAULT NOW()
      );
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS commission_fixed_cop numeric DEFAULT NULL;
    `).catch((mErr) => console.warn("[migration] platform_settings o commission_fixed_cop:", mErr.message))

    // Comisión general de plataforma (% y valor fijo en COP)
    const settingRes = await client.query(
      "SELECT key, value FROM platform_settings WHERE key IN ('default_commission_percentage', 'default_commission_fixed_cop');"
    )
    const settingsMap = new Map<string, string>()
    settingRes.rows.forEach((r: any) => settingsMap.set(r.key, r.value))

    const defaultCommission = settingsMap.has("default_commission_percentage") && settingsMap.get("default_commission_percentage")
      ? Number(settingsMap.get("default_commission_percentage"))
      : 20
    const defaultCommissionFixed = settingsMap.has("default_commission_fixed_cop") && settingsMap.get("default_commission_fixed_cop")
      ? Number(settingsMap.get("default_commission_fixed_cop"))
      : 0

    // Compositores con su comisión personalizada (% y/o valor fijo)
    const composersRes = await client.query(`
      SELECT id, artistic_name, first_name, last_name, email, status, commission_percentage, commission_fixed_cop
      FROM composer
      ORDER BY first_name ASC;
    `)

    return res.status(200).json({
      success: true,
      defaultCommission,
      defaultCommissionFixed,
      defaultCommissionFixedCOP: defaultCommissionFixed,
      composers: composersRes.rows.map((c: any) => {
        const customPct = c.commission_percentage !== null ? Number(c.commission_percentage) : null
        const customFixed = c.commission_fixed_cop !== null && c.commission_fixed_cop !== undefined ? Number(c.commission_fixed_cop) : null
        return {
          id: c.id,
          name: c.artistic_name || `${c.first_name} ${c.last_name}`,
          email: c.email,
          status: c.status,
          customCommission: customPct,
          effectiveCommission: customPct !== null ? customPct : defaultCommission,
          customCommissionFixed: customFixed,
          effectiveCommissionFixed: customFixed !== null ? customFixed : defaultCommissionFixed,
        }
      })
    })
  } catch (error: any) {
    console.error("❌ Error en GET /admin/settings/commission:", error)
    return res.status(500).json({
      success: false,
      message: "Error al consultar configuraciones de comisión",
      error: error.message,
    })
  } finally {
    await client.end()
  }
}

// 2. POST: Actualizar comisión general O comisión específica de un compositor
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const client = getPgClient()
  try {
    const {
      type, // 'general' | 'composer'
      defaultCommission, // number si type === 'general'
      defaultCommissionFixed, // number si type === 'general'
      defaultCommissionFixedCOP, // alias opcional
      composerId, // string si type === 'composer'
      customCommission, // number | null si type === 'composer'
      customCommissionFixed, // number | null si type === 'composer'
    } = (req.body as any) || {}

    await client.connect()

    // Auto-migración defensiva
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        key text PRIMARY KEY,
        value text,
        updated_at timestamptz DEFAULT NOW()
      );
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS commission_fixed_cop numeric DEFAULT NULL;
    `).catch(() => {})

    if (type === "general") {
      const percentage = Number(defaultCommission)
      if (isNaN(percentage) || percentage < 0 || percentage > 100) {
        return res.status(400).json({
          message: "El porcentaje de comisión general debe ser un número válido entre 0 y 100."
        })
      }

      const fixedAmount = Math.max(0, Number(defaultCommissionFixed ?? defaultCommissionFixedCOP ?? 0))

      await client.query(`
        INSERT INTO platform_settings (key, value, updated_at)
        VALUES ('default_commission_percentage', $1, NOW())
        ON CONFLICT (key) DO UPDATE
        SET value = $1, updated_at = NOW();
      `, [percentage.toString()])

      await client.query(`
        INSERT INTO platform_settings (key, value, updated_at)
        VALUES ('default_commission_fixed_cop', $1, NOW())
        ON CONFLICT (key) DO UPDATE
        SET value = $1, updated_at = NOW();
      `, [fixedAmount.toString()])

      return res.status(200).json({
        success: true,
        message: `Parámetros de comisión general actualizados exitosamente: ${percentage}% + $${fixedAmount.toLocaleString("es-CO")} COP por descarga.`,
        defaultCommission: percentage,
        defaultCommissionFixed: fixedAmount,
      })
    } else if (type === "composer") {
      if (!composerId) {
        return res.status(400).json({
          message: "El ID del compositor es obligatorio para actualizar su comisión.",
        })
      }

      let newPercentage: number | null = null
      if (customCommission !== null && customCommission !== undefined && customCommission !== "") {
        newPercentage = Number(customCommission)
        if (isNaN(newPercentage) || newPercentage < 0 || newPercentage > 100) {
          return res.status(400).json({
            message: "El porcentaje de comisión personalizado debe estar entre 0 y 100.",
          })
        }
      }

      let newFixed: number | null = null
      if (customCommissionFixed !== null && customCommissionFixed !== undefined && customCommissionFixed !== "") {
        newFixed = Math.max(0, Number(customCommissionFixed))
      }

      await client.query(`
        UPDATE composer
        SET commission_percentage = $1, commission_fixed_cop = $2
        WHERE id = $3;
      `, [newPercentage, newFixed, composerId])

      return res.status(200).json({
        success: true,
        message: (newPercentage !== null || newFixed !== null)
          ? `Comisión individual asignada (${newPercentage !== null ? `${newPercentage}%` : "Hereda %"} + ${newFixed !== null ? `$${newFixed.toLocaleString("es-CO")} COP` : "Hereda fijo"}) para el compositor.`
          : `El compositor ahora heredará todos los parámetros generales de la plataforma.`,
        composerId,
        customCommission: newPercentage,
        customCommissionFixed: newFixed,
      })
    } else {
      return res.status(400).json({
        message: "Tipo de actualización no válido. Debe ser 'general' o 'composer'."
      })
    }
  } catch (error: any) {
    console.error("❌ Error en POST /admin/settings/commission:", error)
    return res.status(500).json({
      success: false,
      message: "Error al actualizar comisión",
      error: error.message,
    })
  } finally {
    await client.end()
  }
}
