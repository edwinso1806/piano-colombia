import { NextRequest, NextResponse } from "next/server"

const MEDUSA_URL = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ||
  "pk_0372bd6f8b5885e7dcfd759e152d7a9db36782d5eaace95f07e707f2e9f68ce3"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params
    if (!slug) {
      return NextResponse.json({ message: "Partitura requerida" }, { status: 400 })
    }

    const backendRes = await fetch(
      `${MEDUSA_URL}/store/scores/${encodeURIComponent(slug)}/free-download`,
      {
        method: "GET",
        headers: {
          "x-publishable-api-key": PUBLISHABLE_KEY,
        },
        cache: "no-store",
      }
    )

    if (!backendRes.ok) {
      const errData = await backendRes.json().catch(() => ({}))
      return NextResponse.json(
        { message: errData.message || `Error al descargar la partitura (${backendRes.status})` },
        { status: backendRes.status }
      )
    }

    const contentType = backendRes.headers.get("content-type") || "application/pdf"
    const contentDisposition =
      backendRes.headers.get("content-disposition") ||
      `attachment; filename="PianoColombia_${slug}.pdf"`
    const pdfBuffer = await backendRes.arrayBuffer()

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": contentDisposition,
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    })
  } catch (error: any) {
    console.error("❌ Error en proxy de descarga gratuita:", error)
    return NextResponse.json(
      { message: "Error interno al descargar la partitura gratuita", error: error.message },
      { status: 500 }
    )
  }
}
