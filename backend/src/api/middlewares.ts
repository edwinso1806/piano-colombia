import { defineMiddlewares, MedusaRequest, MedusaResponse, MedusaNextFunction } from "@medusajs/framework/http"
import { ensureScoreSchemaOnce } from "../lib/score-db-helper"

const DEFAULT_PUBLISHABLE_KEY = process.env.MEDUSA_PUBLISHABLE_KEY || "pk_0372bd6f8b5885e7dcfd759e152d7a9db36782d5eaace95f07e707f2e9f68ce3"

async function ensureScoreSchemaMiddleware(_req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    await ensureScoreSchemaOnce()
  } catch (_) {}
  next()
}

function customCorsMiddleware(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "http://localhost:3000")
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS, PATCH")
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-publishable-api-key, x-language, x-lang, Accept-Language, x-requesting-user-role, x-requesting-user-email")
  res.setHeader("Access-Control-Allow-Credentials", "true")

  if (req.method === "OPTIONS") {
    return res.status(204).end()
  }

  // Si no viene x-publishable-api-key (ej: tags <img>, descargas directas), inyectar clave pública
  if (!req.headers["x-publishable-api-key"]) {
    req.headers["x-publishable-api-key"] = DEFAULT_PUBLISHABLE_KEY
  }

  next()
}

export default defineMiddlewares({
  routes: [
    {
      matcher: "/media*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/downloads*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/downloads*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/media*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/uploads*",
      bodyParser: {
        sizeLimit: "30mb",
      },
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/composers*",
      bodyParser: {
        sizeLimit: "30mb",
      },
      middlewares: [customCorsMiddleware, ensureScoreSchemaMiddleware],
    },
    {
      matcher: "/store/scores*",
      bodyParser: {
        sizeLimit: "30mb",
      },
      middlewares: [customCorsMiddleware, ensureScoreSchemaMiddleware],
    },
    {
      matcher: "/admin/scores*",
      middlewares: [customCorsMiddleware, ensureScoreSchemaMiddleware],
    },
    {
      matcher: "/admin/composers*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/cms*",
      middlewares: [customCorsMiddleware, ensureScoreSchemaMiddleware],
    },
    {
      matcher: "/admin/cms*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/admin/users*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/admin/dashboard*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/blog*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/admin/blog*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/auth*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/store/wompi*",
      middlewares: [customCorsMiddleware],
    },
    {
      matcher: "/webhooks/wompi*",
      middlewares: [customCorsMiddleware],
    },
  ],
})
