"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useAlert } from "@/context/AlertContext";
import { 
  getComposerProfileApi, 
  updateComposerProfileApi, 
  deactivateComposerSelfApi,
  uploadFileApi, 
  resolveMediaUrl,
  getCmsLegalsApi,
  CmsLegalSettings,
  CmsLegalDocument,
  DEFAULT_CMS_LEGAL_SETTINGS,
} from "@/lib/api-client";
import { COMPOSER_SELF_DEACTIVATION_REASONS } from "@/lib/deactivation-reasons";

export default function CompositorPerfilPage() {
  const router = useRouter();
  const { composer, loginComposer, logoutComposer } = useAuth();
  const { t, language } = useLanguage();
  const { showAlert } = useAlert();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<"es" | "en">("es");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Estados para Dar de Baja Cuenta de Compositor (con encuesta de motivo)
  const [showDeactivateModal, setShowDeactivateModal] = useState(false);
  const [deactivateReasonCode, setDeactivateReasonCode] = useState<string>("");
  const [deactivateReasonDetail, setDeactivateReasonDetail] = useState<string>("");
  const [deactivateConfirmed, setDeactivateConfirmed] = useState(false);
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  // Form States
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [artisticName, setArtisticName] = useState("");
  const [phone, setPhone] = useState("");
  const [region, setRegion] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [deathDate, setDeathDate] = useState("");
  const [bioEs, setBioEs] = useState("");
  const [bioEn, setBioEn] = useState("");
  const [status, setStatus] = useState<string>("DRAFT");
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [approvalAttempts, setApprovalAttempts] = useState<number>(0);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Páginas y Textos Legales desde CMS
  const [cmsLegals, setCmsLegals] = useState<CmsLegalSettings>(DEFAULT_CMS_LEGAL_SETTINGS);
  const [legalModalDoc, setLegalModalDoc] = useState<CmsLegalDocument | null>(null);

  // Bank Account States
  const [bankName, setBankName] = useState("Bancolombia");
  const [accountType, setAccountType] = useState("AHORROS");
  const [accountNumber, setAccountNumber] = useState("");
  const [holderName, setHolderName] = useState("");
  const [documentType, setDocumentType] = useState("CC");
  const [documentNumber, setDocumentNumber] = useState("");

  // Cargar datos reales desde el backend
  useEffect(() => {
    async function loadProfile() {
      if (!composer?.id && !composer?.email) {
        setLoadingProfile(false);
        return;
      }

      try {
        setLoadingProfile(true);
        const data = await getComposerProfileApi(composer.id || composer.email);
        if (data) {
          setFirstName(data.first_name || "");
          setLastName(data.last_name || "");
          setArtisticName(data.artistic_name || "");
          setPhone(data.phone || "");
          setRegion(data.region || "");
          setPhotoUrl(data.photo_url || "");
          setBirthDate(data.birth_date || "");
          setDeathDate(data.death_date || "");
          setBioEs(data.bio_es || "");
          setBioEn(data.bio_en || "");
          setStatus(data.status || "DRAFT");
          setRejectionReason(data.rejection_reason || null);
          setApprovalAttempts(data.approval_attempts !== undefined ? Number(data.approval_attempts) : 0);
          if (data.terms_accepted === true || data.has_accepted_terms === true) {
            setAgreeTerms(true);
          }

          if (data.bank_account) {
            setBankName(data.bank_account.bank_name || "Bancolombia");
            setAccountType(data.bank_account.account_type || "AHORROS");
            setAccountNumber(data.bank_account.account_number || "");
            setHolderName(data.bank_account.holder_name || "");
            setDocumentType(data.bank_account.document_type || "CC");
            setDocumentNumber(data.bank_account.document_number || "");
          }

          // Sincronizar de inmediato y por completo con AuthContext (biografía, foto, datos de identidad y estado)
          if (composer) {
            loginComposer({
              ...composer,
              ...data,
              status: data.status,
              rejection_reason: data.rejection_reason,
            });
          }
        }
      } catch (err: any) {
        console.error("Error al cargar perfil:", err);
      } finally {
        setLoadingProfile(false);
      }
    }

    loadProfile();
  }, [composer?.id, composer?.email]);

  // Sincronizar pestaña de biografía activa con el selector de idioma global
  useEffect(() => {
    setActiveTab(language);
  }, [language]);

  // Cargar términos y condiciones oficiales configurados en CMS
  useEffect(() => {
    getCmsLegalsApi()
      .then((data) => {
        if (data && data.composer_terms) setCmsLegals(data);
      })
      .catch(() => {});
  }, []);

  // Manejar subida de foto a Cloudflare R2
  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showAlert({ type: "error", title: "Formato no válido", message: "Por favor selecciona un archivo de imagen válido (JPG, PNG o WebP)." });
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      showAlert({ type: "error", title: "Archivo demasiado pesado", message: "La imagen no debe superar los 25MB." });
      return;
    }

    setIsUploadingPhoto(true);

    try {
      // Optimización en cliente para carga ultrarrápida a Cloudflare R2
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const img = new Image();
        img.src = reader.result as string;
        img.onload = async () => {
          try {
            const maxWidth = 1600;
            const maxHeight = 1600;
            let width = img.width;
            let height = img.height;

            if (width > maxWidth || height > maxHeight) {
              if (width > height) {
                height = Math.round((height * maxWidth) / width);
                width = maxWidth;
              } else {
                width = Math.round((width * maxHeight) / height);
                height = maxHeight;
              }
            }

            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");

            let optimizedBase64 = reader.result as string;
            let targetType = file.type;

            if (ctx) {
              ctx.drawImage(img, 0, 0, width, height);
              targetType = file.type === "image/png" ? "image/png" : "image/jpeg";
              optimizedBase64 = canvas.toDataURL(targetType, 0.92);
            }

            const uploadRes = await uploadFileApi({
              base64: optimizedBase64,
              fileName: file.name.replace(/\.[^/.]+$/, "") + (targetType === "image/png" ? ".png" : ".jpg"),
              fileType: targetType,
              folder: "composers/photos",
            });

            if (uploadRes && uploadRes.url) {
              const newUrl = uploadRes.url;
              setPhotoUrl(newUrl);

              // Guardar inmediatamente en la base de datos para no obligar a scroll manual
              try {
                const saveRes = await updateComposerProfileApi({
                  id: composer?.id,
                  email: composer?.email,
                  photo_url: newUrl,
                });

                if (saveRes?.composer) {
                  loginComposer({
                    ...composer,
                    ...saveRes.composer,
                    photo_url: saveRes.composer.photo_url || newUrl,
                  });
                } else if (composer) {
                  loginComposer({
                    ...composer,
                    photo_url: newUrl,
                  });
                }

                showAlert({
                  type: "success",
                  title: language === "en" ? "Photo Updated" : "Foto Guardada",
                  message: language === "en" 
                    ? "Official profile picture updated and saved successfully!" 
                    : "¡Fotografía oficial guardada y actualizada con éxito en tu perfil!",
                });
              } catch (saveErr: any) {
                console.error("Error al persistir foto:", saveErr);
                showAlert({
                  type: "warning",
                  message: language === "en"
                    ? "Photo uploaded. Please click 'Save Draft' at the bottom to confirm changes."
                    : "Fotografía subida a Cloudflare R2. Haz clic en 'Guardar Borrador' al final de la página para confirmar.",
                });
              }
            }
          } catch (uploadErr: any) {
            console.error("Error al subir a Cloudflare R2:", uploadErr);
            showAlert({ type: "error", message: "Error al guardar imagen en Cloudflare R2: " + (uploadErr.message || "Error desconocido") });
          } finally {
            setIsUploadingPhoto(false);
          }
        };
        img.onerror = async () => {
          // Fallback a base64 directo si no se puede leer la imagen en canvas
          try {
            const uploadRes = await uploadFileApi({
              base64: reader.result as string,
              fileName: file.name,
              fileType: file.type,
              folder: "composers/photos",
            });
            if (uploadRes && uploadRes.url) {
              const newUrl = uploadRes.url;
              setPhotoUrl(newUrl);

              try {
                const saveRes = await updateComposerProfileApi({
                  id: composer?.id,
                  email: composer?.email,
                  photo_url: newUrl,
                });

                if (saveRes?.composer) {
                  loginComposer({
                    ...composer,
                    ...saveRes.composer,
                    photo_url: saveRes.composer.photo_url || newUrl,
                  });
                } else if (composer) {
                  loginComposer({
                    ...composer,
                    photo_url: newUrl,
                  });
                }

                showAlert({
                  type: "success",
                  title: language === "en" ? "Photo Updated" : "Foto Guardada",
                  message: language === "en"
                    ? "Profile picture updated and saved successfully!"
                    : "¡Fotografía actualizada y guardada con éxito!",
                });
              } catch {
                showAlert({
                  type: "warning",
                  message: "Foto subida a Cloudflare R2. Haz clic en 'Guardar Borrador' para confirmar.",
                });
              }
            }
          } catch (errFallback: any) {
            showAlert({ type: "error", message: "Error al guardar imagen en Cloudflare R2: " + errFallback.message });
          } finally {
            setIsUploadingPhoto(false);
          }
        };
      };
    } catch (err: any) {
      setIsUploadingPhoto(false);
      showAlert({ type: "error", title: "Error al procesar", message: "Error al procesar el archivo: " + err.message });
    }
  };

  // Ejecución real del guardado de perfil
  const executeSaveProfile = async (submitForReview = false) => {
    setIsSaving(true);

    try {
      const payload = {
        id: composer?.id,
        email: composer?.email,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        artistic_name: artisticName.trim() || `${firstName.trim()} ${lastName.trim()}`,
        phone: phone.trim(),
        region: region.trim(),
        bio: (bioEs || bioEn).trim().slice(0, 300),
        bio_es: (bioEs || bioEn).trim().slice(0, 300),
        bio_en: "",
        birth_date: birthDate.trim() || null,
        death_date: deathDate.trim() || null,
        terms_accepted: agreeTerms,
        photo_url: photoUrl.trim(),
        submit_for_review: submitForReview,
        bank_account: {
          bank_name: bankName,
          account_type: accountType,
          account_number: accountNumber.trim(),
          holder_name: holderName.trim() || `${firstName.trim()} ${lastName.trim()}`,
          document_type: documentType,
          document_number: documentNumber.trim(),
        },
      };

      const res = await updateComposerProfileApi(payload);

      // Actualizar sesión en AuthContext
      if (res.composer) {
        loginComposer({
          id: res.composer.id,
          artistic_name: res.composer.artistic_name,
          email: res.composer.email,
          first_name: res.composer.first_name,
          last_name: res.composer.last_name,
          phone: res.composer.phone,
          region: res.composer.region,
          status: res.composer.status,
          photo_url: res.composer.photo_url,
          bio_es: res.composer.bio_es,
          bio_en: res.composer.bio_en,
          birth_date: res.composer.birth_date,
          death_date: res.composer.death_date,
        });
        if (res.composer.status) {
          setStatus(res.composer.status);
        }
        if (res.composer.approval_attempts !== undefined) {
          setApprovalAttempts(Number(res.composer.approval_attempts));
        }
        if (res.composer.rejection_reason !== undefined) {
          setRejectionReason(res.composer.rejection_reason);
        }
      }

      if (submitForReview) {
        setStatus("PENDING_APPROVAL");
        setRejectionReason(null);
      }

      const alertMsg = res.message || (submitForReview
        ? (language === "en"
            ? "Your information was submitted successfully for review. The curation team will evaluate your profile."
            : "Tu información fue enviada exitosamente a revisión técnica por el comité de Piano Colombia.")
        : (language === "en"
            ? "Profile changes saved successfully in the database."
            : "Borrador de perfil guardado correctamente en la base de datos."));

      showAlert({
        type: res.was_approved ? "warning" : "success",
        title: submitForReview
          ? (language === "en" ? "Profile in Review" : "Solicitud Enviada a Revisión")
          : (language === "en" ? "Changes Saved" : "Cambios Guardados"),
        message: alertMsg,
        duration: 5000,
      });
    } catch (err: any) {
      console.error("Error al guardar perfil:", err);
      showAlert({
        type: "error",
        title: language === "en" ? "Error Saving Profile" : "Error al Guardar Perfil",
        message: err.message || (language === "en" ? "An error occurred while saving profile." : "Ocurrió un error al guardar los cambios."),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmSelfDeactivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeactivateError(null);

    if (!deactivateReasonCode) {
      setDeactivateError(
        language === "en"
          ? "Please select a reason from the list before continuing."
          : "Por favor selecciona un motivo de la lista antes de continuar."
      );
      return;
    }

    if (deactivateReasonCode === "OTHER" && deactivateReasonDetail.trim().length < 3) {
      setDeactivateError(
        language === "en"
          ? "Please tell us briefly the reason for leaving when selecting 'Other reason'."
          : "Por favor cuéntanos brevemente el motivo al seleccionar 'Otro motivo'."
      );
      return;
    }

    if (!deactivateConfirmed) {
      setDeactivateError(
        language === "en"
          ? "Please confirm that you understand your profile and scores will be unpublished from the store."
          : "Por favor marca la casilla de confirmación antes de dar de baja tu cuenta."
      );
      return;
    }

    setIsDeactivating(true);
    try {
      await deactivateComposerSelfApi({
        id: composer?.id,
        email: composer?.email,
        reason_code: deactivateReasonCode,
        reason_detail: deactivateReasonDetail.trim() || undefined,
      });

      setShowDeactivateModal(false);
      logoutComposer({ silent: true });
      router.replace("/compositor/login?deactivated=true");
    } catch (err: any) {
      setDeactivateError(
        err.message ||
          (language === "en"
            ? "Could not deactivate your composer account. Please try again."
            : "No fue posible dar de baja tu cuenta de compositor. Intenta nuevamente.")
      );
    } finally {
      setIsDeactivating(false);
    }
  };

  const handleSaveProfile = (submitForReview = false) => {
    if (submitForReview) {
      if (!agreeTerms) {
        showAlert({
          type: "warning",
          title: language === "en" ? "Authorization Required" : "Autorización Requerida",
          message: language === "en"
            ? "You must accept the Terms and Conditions for Composers before submitting your profile for review. Submission cannot proceed without authorization."
            : "Debes marcar la casilla de 'Acepto términos y condiciones' antes de mandar tu perfil a revisión. No se permite continuar hasta otorgar la autorización.",
          duration: 6000,
        });
        return;
      }
      if (!bioEs.trim()) {
        showAlert({
          type: "warning",
          title: language === "en" ? "Biography Required" : "Biografía Requerida",
          message: language === "en"
            ? "Please write your biography before submitting for review."
            : "Por favor redacta tu biografía antes de enviar a revisión.",
        });
        return;
      }
      if (bioEs.trim().length > 300) {
        showAlert({
          type: "warning",
          title: language === "en" ? "Biography Limit Exceeded" : "Biografía Demasiado Extensa",
          message: language === "en"
            ? "The biography must not exceed 300 characters approx."
            : "La biografía no debe superar los 300 caracteres aproximados.",
        });
        return;
      }
      if (!bankName.trim() || !accountNumber.trim() || !documentNumber.trim()) {
        showAlert({
          type: "warning",
          title: language === "en" ? "Bank Details Incomplete" : "Datos Bancarios Incompletos",
          message: language === "en"
            ? "Please complete your bank account details for royalty payouts before submitting for review."
            : "Por favor completa tus datos bancarios para la liquidación de regalías antes de enviar a revisión.",
        });
        return;
      }
    }

    const isCurrentlyApproved = composer?.status === "APPROVED";
    if (submitForReview && isCurrentlyApproved) {
      setShowConfirmModal(true);
      return;
    }
    executeSaveProfile(submitForReview);
  };

  const isApproved = composer?.status === "APPROVED";

  return (
    <div className="space-y-8 text-[#111C2D] w-full max-w-full min-w-0">
      
      {/* Header Principal de la Sección */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F0F3FF] border border-[#0071BC]/10 text-[#0071BC] text-[11px] font-extrabold uppercase tracking-wider mb-2 font-montserrat">
            <span className="material-symbols-outlined text-xs">badge</span>
            {language === "en" ? "Author Dossier • Cloudflare R2 Secure Storage" : "Ficha de Autor • Almacenamiento Seguro Cloudflare R2"}
          </div>
          <h1 className="text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
            {t("profile.header_title", "Perfil & Biografía Oficial")}
          </h1>
          <p className="text-xs md:text-sm text-[#4C4546] font-medium max-w-2xl leading-relaxed">
            {t("profile.header_desc", "Gestiona tu identidad musical pública, biografía bilingüe y cuenta bancaria para la transferencia de regalías.")}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold font-montserrat ${
            status === "APPROVED" 
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200" 
              : status === "BLOCKED"
              ? "bg-rose-950 text-white border border-rose-800"
              : status === "REJECTED"
              ? "bg-amber-100 text-amber-950 border border-amber-300"
              : status === "PENDING_APPROVAL"
              ? "bg-blue-50 text-[#0071BC] border border-blue-200"
              : "bg-slate-100 text-slate-700 border border-slate-300"
          }`}>
            <span className="material-symbols-outlined text-sm">
              {status === "APPROVED" 
                ? "verified" 
                : status === "BLOCKED" 
                ? "block" 
                : status === "REJECTED" 
                ? "edit_note" 
                : status === "PENDING_APPROVAL" 
                ? "hourglass_top" 
                : "edit_document"}
            </span>
            {status === "APPROVED" 
              ? t("profile.status_approved", "Compositor Aprobado") 
              : status === "BLOCKED"
              ? t("profile.status_blocked", "Acceso Bloqueado")
              : status === "REJECTED"
              ? `${t("profile.status_rejected", "Requiere Corrección")} (${t("profile.attempt", "Intento")} #${approvalAttempts})`
              : status === "PENDING_APPROVAL"
              ? `${t("profile.status_in_review", "En Revisión")} (${t("profile.attempt", "Intento")} #${approvalAttempts})`
              : t("profile.status_draft", "Borrador (No Enviado)")}
          </span>
        </div>
      </div>

      {/* Banner de Bloqueo Definitivo */}
      {status === "BLOCKED" && (
        <div className="p-6 rounded-2xl bg-rose-950 text-white border border-rose-800 shadow-md animate-in fade-in duration-200 space-y-2">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-3xl text-rose-400">block</span>
            <h2 className="text-base font-black font-montserrat tracking-tight">
              {t("profile.blocked_banner_title", "Solicitud No Aceptada Definitivamente en Piano Colombia")}
            </h2>
          </div>
          <p className="text-xs text-rose-200 leading-relaxed">
            {t("profile.blocked_banner_desc", "La administración y curaduría de Piano Colombia ha resuelto no aceptar tu postulación de forma definitiva para formar parte del catálogo de autores.")}
          </p>
          {rejectionReason && (
            <div className="p-3 bg-black/40 rounded-xl border border-rose-900 text-xs italic text-rose-100">
              "{rejectionReason}"
            </div>
          )}
          <p className="text-[11px] text-rose-300">
            {t("profile.blocked_no_resubmit", "No es posible realizar nuevas modificaciones ni reenviar este perfil.")}
          </p>
        </div>
      )}

      {/* Banner de Sugerencias y Observaciones de Moderación */}
      {status === "REJECTED" && (
        <div className="p-6 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 shadow-sm space-y-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-2xl text-amber-700">edit_note</span>
              <h2 className="text-sm font-black font-montserrat uppercase tracking-wider text-amber-950">
                {t("profile.rejected_banner_title", "Sugerencias y Observaciones del Administrador / Moderador")}
              </h2>
            </div>
            <span className="text-[11px] font-mono font-bold bg-amber-200/80 px-2.5 py-1 rounded-full text-amber-900 border border-amber-300">
              {t("profile.rejected_banner_subtitle", "Revisión Anterior: Intento #")}{approvalAttempts}
            </span>
          </div>

          <p className="text-xs text-amber-900 leading-relaxed font-medium">
            {t("profile.rejected_banner_desc", "El equipo curatorial y administrativo evaluó tu postulación y solicita que atiendas las siguientes sugerencias para habilitar tu catálogo oficial:")}
          </p>

          <div className="p-4 bg-white rounded-xl border border-amber-300 text-xs font-semibold text-rose-900 italic leading-relaxed shadow-2xs">
            "{rejectionReason || "Por favor revisa la fotografía de autor, la precisión biográfica o la coincidencia de los datos bancarios con tu documento."}"
          </div>

          <div className="p-3 bg-amber-100/70 rounded-xl text-[11px] text-amber-950 flex items-center gap-2">
            <span className="material-symbols-outlined text-base text-amber-700">info</span>
            <span>
              {t("profile.rejected_what_to_do", "Se ha vuelto a habilitar tu botón para enviar de nuevo a revisión. Modifica los campos señalados y haz clic abajo en \"Guardar y Enviar a Revisión\" para registrar el Intento #")}{approvalAttempts + 1}. Tu perfil se bloqueará nuevamente en revisión solo hasta la acción del administrador.
            </span>
          </div>
        </div>
      )}

      {/* Banner de Perfil en Borrador (Aún no enviado a revisión) */}
      {status === "DRAFT" && (
        <div className="p-5 rounded-2xl bg-[#FFF9ED] border-2 border-[#FBB03B]/40 text-amber-950 flex items-start gap-3.5 shadow-xs animate-in fade-in duration-200">
          <span className="material-symbols-outlined text-2xl text-[#e09b2e] shrink-0 mt-0.5">draw</span>
          <div className="text-xs space-y-1">
            <strong className="block font-montserrat uppercase tracking-wider text-[11px] text-[#111C2D]">
              {t("profile.draft_banner_title", "Perfil en Borrador • Completa tu Información para Solicitar Aprobación")}
            </strong>
            <span className="text-[#4C4546] font-medium block leading-relaxed">
              {t("profile.draft_banner_desc", "¡Bienvenido a Piano Colombia! Para que tu perfil sea evaluado por los curadores y habilitar la publicación de tus obras en el catálogo, sube tu fotografía de retrato oficial, redacta tu biografía y verifica tus datos bancarios para regalías. Cuando todo esté completo, haz clic abajo en \"Guardar y Enviar a Revisión\".")}
            </span>
          </div>
        </div>
      )}

      {/* Banner de Perfil en Revisión */}
      {status === "PENDING_APPROVAL" && !rejectionReason && (
        <div className="p-4 rounded-2xl bg-[#F0F3FF] border border-[#0071BC]/20 text-[#0071BC] flex items-center gap-3 animate-in fade-in duration-200">
          <span className="material-symbols-outlined text-2xl shrink-0">hourglass_top</span>
          <div className="text-xs leading-relaxed">
            <strong className="block font-montserrat uppercase tracking-wider text-[11px]">
              {t("profile.pending_banner_title", "Solicitud en Proceso de Moderación (Intento #")}{approvalAttempts})
            </strong>
            <span>
              {t("profile.pending_banner_desc", "Tus datos y fotografía oficial se encuentran en cola de revisión técnica por nuestros curadores. Te notificaremos a tu correo electrónico en cuanto sea validado.")}
            </span>
          </div>
        </div>
      )}

      {/* Banner de Advertencia para Compositor Activo */}
      {status === "APPROVED" && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-3.5 shadow-xs animate-in fade-in duration-200">
          <span className="material-symbols-outlined text-2xl text-amber-600 shrink-0">warning</span>
          <div className="text-xs space-y-1">
            <span className="font-extrabold font-montserrat uppercase tracking-wider block text-amber-950">
              {t("profile.active_warning_title", "⚠️ Perfil Activo & Visibilidad en Tienda")}
            </span>
            <span className="text-amber-900 font-medium block leading-relaxed">
              {t("profile.active_warning_desc", "Tu perfil y catálogo se encuentran actualmente Aprobados y Visibles en la tienda pública. Si realizas modificaciones en tu biografía, fotografía o datos bancarios y haces clic en \"Guardar y Enviar a Revisión\", tu perfil y todas tus partituras registradas se inactivarán temporalmente de la tienda hasta que un administrador de Piano Colombia valide y apruebe los cambios.")}
            </span>
          </div>
        </div>
      )}

      {/* Estado de carga */}

      {loadingProfile ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-black/5 shadow-xs">
          <div className="w-8 h-8 border-3 border-[#0071BC] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-xs font-bold text-[#4C4546] uppercase tracking-wider font-montserrat">
            {t("profile.loading_from_db", "Cargando perfil desde base de datos...")}
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          
          {/* Card 1: Fotografía Oficial & Datos Institucionales */}
          <div className="bg-white p-6 lg:p-8 rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] space-y-6">
            <h2 className="text-lg font-black font-montserrat text-[#111C2D] border-b border-black/5 pb-3 flex items-center gap-2">
              <span className="material-symbols-outlined text-[#0071BC]">photo_camera</span>
              {t("profile.section_1_title", "1. Fotografía Oficial & Datos de Identidad")}
            </h2>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              {/* Foto de Autor con Cloudflare R2 */}
              <div className="lg:col-span-4 flex flex-col items-center text-center p-6 bg-[#F0F3FF]/50 rounded-2xl border border-black/5">
                <span className="text-xs font-bold font-montserrat text-[#111C2D] mb-1">{t("profile.photo_title", "Fotografía de Retrato")}</span>
                <p className="text-[11px] text-[#4C4546] mb-4">{t("profile.photo_subtitle", "Alojada de forma segura en Cloudflare R2")}</p>
                
                <div className="relative w-36 h-36 rounded-full overflow-hidden shadow-md mb-4 group border-2 border-[#FBB03B] bg-[#111C2D] flex items-center justify-center text-3xl font-montserrat font-black text-white">
                  {photoUrl ? (
                    <img src={resolveMediaUrl(photoUrl)} alt="Foto de perfil" className="w-full h-full object-cover" />
                  ) : (
                    <span>
                      {(artisticName || firstName || "PC").slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  {isUploadingPhoto && (
                    <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white text-[10px] font-bold">
                      <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin mb-1"></div>
                      {t("profile.photo_uploading", "Subiendo a R2...")}
                    </div>
                  )}
                </div>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handlePhotoFileChange}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingPhoto}
                  className="flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-200/60 text-[#111C2D] text-xs font-bold rounded-xl transition border border-black/10 shadow-xs font-montserrat disabled:opacity-50 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base text-[#0071BC]">cloud_upload</span>
                  <span>{photoUrl ? t("profile.photo_upload_btn", "Cambiar Fotografía") : t("profile.photo_upload_new", "Subir Fotografía a R2")}</span>
                </button>
              </div>

              {/* Campos de Identidad */}
              <div className="lg:col-span-8 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#111C2D] mb-1.5 font-montserrat">{t("profile.first_name", "Nombres *")}</label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Ej: Alex"
                      className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-3 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#111C2D] mb-1.5 font-montserrat">{t("profile.last_name", "Apellidos *")}</label>
                    <input
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Ej: Ríos"
                      className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-3 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#111C2D] mb-1.5 font-montserrat">
                      {t("profile.artistic_name", "Nombre Artístico / Seudónimo (como aparecerá en la tienda) *")}
                    </label>
                    <input
                      type="text"
                      required
                      value={artisticName}
                      onChange={(e) => setArtisticName(e.target.value)}
                      placeholder={language === "en" ? "e.g.: Maestro Adolfo Mejía" : "Ej: Maestro Adolfo Mejía"}
                      className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-3 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                    />
                    <p className="text-[11px] text-[#4C4546] mt-1 font-medium">
                      {language === "en" 
                        ? "Clarification: Official public name that will appear on your score covers and in the store."
                        : "Claridad: Nombre oficial con el que figurarás en las portadas de tus partituras y en la tienda."}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#111C2D] mb-1.5 font-montserrat">{t("profile.phone", "Teléfono de Contacto *")}</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+57 316 694 3197"
                      className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-3 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#111C2D] mb-1.5 font-montserrat">{t("profile.region", "Ciudad / Región Cultural *")}</label>
                  <input
                    type="text"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="Ej: Bello, Antioquia / Región Andina"
                    className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-3 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>
              </div>

            </div>
          </div>

          {/* Card 2: Biografía & Fechas de Autor */}
          <div className="bg-white p-6 lg:p-8 rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] space-y-6">
            <div className="border-b border-black/5 pb-3">
              <h2 className="text-lg font-black font-montserrat text-[#111C2D] flex items-center gap-2">
                <span className="material-symbols-outlined text-[#0071BC]">history_edu</span>
                {t("profile.section_2_title", "2. Datos Biográficos & Reseña de Autor")}
              </h2>
              <p className="text-[11px] text-[#4C4546] mt-0.5">{t("profile.section_2_subtitle", "Visible para el público y compradores en el catálogo internacional.")}</p>
            </div>

            {/* Fechas de Nacimiento y Defunción (Antes de la Biografía) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pb-5 border-b border-black/5">
              <div>
                <label className="block text-xs font-bold text-[#111C2D] mb-1.5 font-montserrat flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-[#0071BC]">calendar_today</span>
                  <span>{t("profile.birth_date", "Fecha de Nacimiento")}</span>
                </label>
                <input
                  type="date"
                  value={birthDate}
                  max={new Date().toISOString().split("T")[0]}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-2.5 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] transition"
                />
                <p className="text-[11px] text-[#4C4546] mt-1 font-medium">
                  {language === "en" ? "Official birth date of the composer" : "Fecha oficial de nacimiento del compositor"}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-[#111C2D] font-montserrat flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-sm text-slate-500">hourglass_bottom</span>
                    <span>{t("profile.death_date", "Fecha de Defunción")}</span>
                  </label>
                  {deathDate && (
                    <button
                      type="button"
                      onClick={() => setDeathDate("")}
                      className="text-[10px] font-bold text-[#0071BC] hover:underline cursor-pointer"
                    >
                      {language === "en" ? "Clear (Living author)" : "Limpiar (Autor en vida)"}
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={deathDate}
                  max={new Date().toISOString().split("T")[0]}
                  onChange={(e) => setDeathDate(e.target.value)}
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-2.5 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] transition"
                />
                <p className="text-[11px] text-[#4C4546] mt-1 font-medium">
                  {language === "en" 
                    ? "Optional: Leave empty if composer is living / contemporary" 
                    : "Opcional: Dejar en blanco si el compositor está con vida / contemporáneo"}
                </p>
              </div>
            </div>

            {/* Biografía Única con Traducción Automática ES <-> EN */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-sm font-bold font-montserrat text-[#111C2D] flex items-center gap-1">
                    <span>{language === "en" ? "Biographical Summary" : "Biografía Resumida"}</span>
                    <span className="text-[#C1272D]">*</span>
                  </label>
                  <p className="text-[11px] text-[#4C4546]">
                    {language === "en"
                      ? "Write your biography in English or Spanish (max. 300 characters); it will be automatically translated to the other language."
                      : "Escribe tu biografía en español o en inglés (máx. 300 caracteres); la plataforma la traducirá automáticamente al otro idioma."}
                  </p>
                </div>
                <span className={`text-[11px] font-bold font-montserrat px-2.5 py-0.5 rounded-md transition ${
                  bioEs.length >= 300
                    ? "text-red-700 bg-red-50 border border-red-200"
                    : bioEs.length > 250
                    ? "text-amber-700 bg-amber-50 border border-amber-200"
                    : "text-[#4C4546] bg-[#F0F3FF]"
                }`}>
                  {bioEs.length} / 300 {t("profile.characters", "caracteres")}
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={300}
                value={bioEs}
                onChange={(e) => setBioEs(e.target.value.slice(0, 300))}
                placeholder={
                  language === "en"
                    ? "Concisely describe your musical background, style, and repertoire (max. 300 characters)..."
                    : "Describe de forma concisa tu trayectoria musical, estilo compositivo y formación principal (máximo 300 caracteres)..."
                }
                className="w-full p-4 rounded-xl bg-[#F0F3FF]/50 border border-black/5 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] transition-all resize-none shadow-2xs leading-relaxed"
              />
            </div>
          </div>

          {/* Card 3: Datos Bancarios & Fiscales */}
          <div className="bg-white p-6 lg:p-8 rounded-2xl border border-black/5 shadow-xs space-y-6">
            <h2 className="text-lg font-black font-montserrat text-[#111C2D] border-b border-black/5 pb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#0071BC]">account_balance</span>
                <span>{t("profile.section_3_title", "3. Cuenta Bancaria para Transferencia de Regalías")}</span>
              </div>
              <span className="text-[11px] font-bold text-[#4C4546]">
                {t("profile.section_3_subtitle", "Para liquidación de ventas (PSE / Wompi)")}
              </span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">{t("profile.bank_name", "Entidad Bancaria *")}</label>
                <select
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-3 py-2.5 text-xs font-semibold text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                >
                  <option value="Bancolombia">Bancolombia</option>
                  <option value="Davivienda">Davivienda</option>
                  <option value="Banco de Bogotá">Banco de Bogotá</option>
                  <option value="BBVA">BBVA Colombia</option>
                  <option value="Nequi">Nequi</option>
                  <option value="Daviplata">Daviplata</option>
                  <option value="Colpatria">Scotiabank Colpatria</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">{t("profile.account_type", "Tipo de Cuenta *")}</label>
                <select
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value)}
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-3 py-2.5 text-xs font-semibold text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                >
                  <option value="AHORROS">{t("profile.account_type_savings", "Cuenta de Ahorros")}</option>
                  <option value="CORRIENTE">{t("profile.account_type_checking", "Cuenta Corriente")}</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">{t("profile.account_number", "Número de Cuenta *")}</label>
                <input
                  type="text"
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="Ej: 10312813181"
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-2.5 text-xs text-[#111C2D] font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">{t("profile.document_type", "Tipo de Documento *")}</label>
                <select
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value)}
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-3 py-2.5 text-xs font-semibold text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                >
                  <option value="CC">{language === "en" ? "National ID (CC)" : "Cédula de Ciudadanía (CC)"}</option>
                  <option value="NIT">{language === "en" ? "Tax ID (NIT)" : "Número de Identificación Tributaria (NIT)"}</option>
                  <option value="CE">{language === "en" ? "Foreigner ID (CE)" : "Cédula de Extranjería (CE)"}</option>
                  <option value="PASAPORTE">{language === "en" ? "Passport" : "Pasaporte"}</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">{t("profile.document_number", "Número de Documento *")}</label>
                <input
                  type="text"
                  required
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value)}
                  placeholder="Ej: 98703268"
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-2.5 text-xs text-[#111C2D] font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">{t("profile.holder_name", "Nombre del Titular de la Cuenta *")}</label>
                <input
                  type="text"
                  required
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  placeholder={t("profile.holder_name", "Nombre completo tal como figura en el banco")}
                  className="w-full bg-[#F0F3FF] border border-black/5 rounded-xl px-4 py-2.5 text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>
            </div>
          </div>

          {/* Card 4: Autorización y Términos y Condiciones para Compositores */}
          <div className="bg-white p-6 lg:p-8 rounded-2xl border border-black/5 shadow-xs space-y-4">
            <h2 className="text-lg font-black font-montserrat text-[#111C2D] border-b border-black/5 pb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#0071BC]">gavel</span>
                <span>{language === "en" ? "4. Terms & Conditions and Distribution Authorization" : "4. Términos y Condiciones y Autorización Editorial"}</span>
              </div>
              <span className="text-[11px] font-bold text-red-600 uppercase tracking-wider font-montserrat">
                {language === "en" ? "* Mandatory to submit" : "* Requisito Obligatorio"}
              </span>
            </h2>

            <div className={`p-5 rounded-2xl border transition-all ${
              agreeTerms 
                ? "bg-emerald-50/70 border-emerald-300 text-emerald-950 shadow-2xs" 
                : "bg-[#FFF9ED] border-[#FBB03B]/70 text-amber-950 shadow-2xs"
            }`}>
              <label className="flex items-start gap-3.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={agreeTerms}
                  onChange={(e) => setAgreeTerms(e.target.checked)}
                  className="mt-1 w-5 h-5 rounded border-gray-300 text-[#0071BC] focus:ring-[#0071BC] cursor-pointer shrink-0"
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black font-montserrat text-xs sm:text-sm text-[#111C2D]">
                      {language === "en"
                        ? "I accept the Terms and Conditions for Composers & Digital Distribution License"
                        : "Acepto los Términos y Condiciones para Compositores y la Licencia de Distribución Digital"}
                    </span>
                    <span className="text-red-600 font-black text-sm">*</span>
                    {agreeTerms ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-200/80 px-2.5 py-0.5 rounded-full border border-emerald-300">
                        <span className="material-symbols-outlined text-xs">verified</span>
                        {language === "en" ? "Authorized" : "Autorizado"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-200/80 px-2.5 py-0.5 rounded-full border border-amber-300">
                        <span className="material-symbols-outlined text-xs">pending</span>
                        {language === "en" ? "Authorization Pending" : "Pendiente de Autorizar"}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#4C4546] leading-relaxed font-normal">
                    {language === "en"
                      ? "You must explicitly authorize these terms before sending your profile to review. Piano Colombia will verify your identity, biographical dossier, and banking data according to Colombian Law 23 of 1982."
                      : "Debes autorizar expresamente estos términos antes de crear tu perfil y mandarlo a revisión. Piano Colombia validará tu identidad, dossier biográfico y cuenta bancaria de conformidad con la Ley 23 de 1982 y normativas de derechos de autor."}
                    {" "}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setLegalModalDoc(cmsLegals.composer_terms);
                      }}
                      className="text-[#0071BC] font-bold hover:underline inline-flex items-center gap-0.5 cursor-pointer ml-1 font-montserrat"
                    >
                      <span>{language === "en" ? "Read full Terms & Conditions" : "Leer Términos y Condiciones completos"}</span>
                      <span className="material-symbols-outlined text-xs">open_in_new</span>
                    </button>
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* Barra de Acciones y Guardado */}
          <div className="p-6 bg-white rounded-2xl border border-black/5 shadow-md flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6 overflow-hidden">
            <div className="space-y-1.5 flex-1 min-w-0 max-w-xl">
              <span className="text-sm font-bold text-[#111C2D] block font-montserrat">
                {status === "BLOCKED" 
                  ? t("profile.status_blocked", "Acceso Bloqueado") 
                  : status === "REJECTED" 
                  ? t("profile.ready_resubmit_title", "¿Listo para reenviar tus correcciones?") 
                  : status === "PENDING_APPROVAL"
                  ? t("profile.pending_review_title", "Solicitud en proceso de moderación")
                  : t("profile.ready_submit_title", "¿Todo listo para la aprobación de tu cuenta?")}
              </span>
              <p className="text-xs text-[#4C4546] leading-relaxed">
                {status === "BLOCKED"
                  ? t("profile.blocked_no_resubmit", "Esta postulación no admite reenvíos por resolución administrativa definitiva.")
                  : status === "REJECTED"
                  ? (language === "en"
                      ? `When you resubmit, review attempt #${approvalAttempts + 1} will be registered and the button will lock again until the administrator approves or sends further suggestions.`
                      : `Al reenviar, se registrará el nuevo intento de revisión (Intento #${approvalAttempts + 1}) y el botón se bloqueará de nuevo en espera de la evaluación final del administrador.`)
                  : status === "PENDING_APPROVAL"
                  ? t("profile.pending_review_desc", "Tu postulación se encuentra en lista de espera de revisión técnica por los administradores y curadores de Piano Colombia.")
                  : t("profile.ready_submit_desc", "Al enviar a revisión, el administrador podrá validar tu fotografía en R2, tus datos biográficos y habilitar tu catálogo.")}
              </p>
            </div>

            {status !== "BLOCKED" ? (
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full xl:w-auto justify-start sm:justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => handleSaveProfile(false)}
                  disabled={isSaving}
                  className="w-full sm:w-auto px-5 py-3 text-xs font-bold text-[#4C4546] hover:bg-[#F0F3FF] rounded-xl transition font-montserrat border border-black/10 disabled:opacity-50 cursor-pointer whitespace-nowrap text-center"
                >
                  {isSaving ? t("profile.saving", "Guardando...") : t("profile.save_draft_btn", "Guardar Cambios")}
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveProfile(true)}
                  disabled={isSaving || status === "PENDING_APPROVAL"}
                  title={
                    status === "PENDING_APPROVAL"
                      ? (language === "en"
                          ? "Your profile is currently under review by Piano Colombia administration"
                          : "Tu solicitud se encuentra actualmente en proceso de revisión por los administradores")
                      : undefined
                  }
                  className={`w-full sm:w-auto px-6 py-3 text-xs font-extrabold uppercase tracking-wider rounded-xl transition shadow-md font-montserrat flex items-center justify-center gap-2 whitespace-nowrap shrink-0 ${
                    status === "PENDING_APPROVAL"
                      ? "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed shadow-none"
                      : status === "REJECTED"
                      ? "bg-[#0071BC] hover:bg-[#005c99] text-white cursor-pointer"
                      : "bg-[#FBB03B] hover:bg-[#e09b2e] text-[#111C2D] cursor-pointer"
                  } disabled:opacity-60`}
                >
                  <span className="material-symbols-outlined text-base shrink-0">
                    {status === "PENDING_APPROVAL"
                      ? "hourglass_top"
                      : status === "REJECTED"
                      ? "published_with_changes"
                      : "send"}
                  </span>
                  <span className="whitespace-nowrap">
                    {isSaving
                      ? t("profile.saving", "Guardando...")
                      : status === "PENDING_APPROVAL"
                      ? (language === "en" ? "In Review by Administration" : "En Revisión por Administración")
                      : status === "REJECTED"
                      ? `${t("profile.save_resubmit_btn", "Guardar y Enviar a Revisión")} (${t("profile.attempt", "Intento")} #${approvalAttempts + 1})`
                      : t("profile.save_review_btn", "Guardar y Enviar a Revisión")}
                  </span>
                </button>
              </div>
            ) : (
              <div className="text-xs font-bold text-rose-700 bg-rose-50 px-4 py-2 rounded-xl border border-rose-200 shrink-0">
                {t("profile.status_blocked", "Acceso Bloqueado")}
              </div>
            )}
          </div>

          {/* Zona de Baja de Cuenta de Compositor */}
          {status !== "DEACTIVATED" && (
            <div className="p-6 bg-rose-50/50 rounded-2xl border border-rose-200/80 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2 text-rose-800">
                  <span className="material-symbols-outlined text-lg">person_off</span>
                  <h3 className="text-sm font-black font-montserrat">
                    {language === "en"
                      ? "Deactivate & Unpublish Composer Account"
                      : "Dar de Baja Cuenta de Compositor"}
                  </h3>
                </div>
                <p className="text-xs text-[#4C4546] leading-relaxed">
                  {language === "en"
                    ? "Your public composer profile and all your sheet music will be immediately unpublished from the store. Users who already purchased your works will keep guaranteed access to download their licensed copies. Your buyer account (if any) will not be affected."
                    : "Tu perfil público de compositor y todas tus partituras se despublicarán de inmediato de la tienda. Los usuarios que ya compraron tus obras conservarán acceso garantizado para descargarlas. Si también tienes cuenta de comprador, esta no se verá afectada."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeactivateReasonCode("");
                  setDeactivateReasonDetail("");
                  setDeactivateConfirmed(false);
                  setDeactivateError(null);
                  setShowDeactivateModal(true);
                }}
                className="px-5 py-2.5 bg-white hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-300 font-extrabold text-xs uppercase tracking-wider rounded-xl transition font-montserrat flex items-center gap-1.5 shrink-0 cursor-pointer shadow-2xs"
              >
                <span className="material-symbols-outlined text-base">person_remove</span>
                <span>{language === "en" ? "Deactivate Account" : "Dar de Baja Mi Cuenta"}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal de Encuesta y Confirmación para Dar de Baja Cuenta de Compositor */}
      {showDeactivateModal && (
        <div
          onClick={() => !isDeactivating && setShowDeactivateModal(false)}
          className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] overflow-y-auto animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl p-6 sm:p-8 max-w-xl w-full border border-rose-200 shadow-2xl space-y-5 my-8 text-[#111C2D]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 border border-rose-200">
                  <span className="material-symbols-outlined text-2xl">person_off</span>
                </div>
                <div>
                  <h3 className="text-lg font-black font-montserrat text-[#111C2D]">
                    {language === "en" ? "Deactivate Composer Account" : "Dar de Baja Cuenta de Compositor"}
                  </h3>
                  <p className="text-xs text-[#4C4546]">
                    {language === "en"
                      ? "Tell us why you are leaving so we can keep improving Piano Colombia."
                      : "Cuéntanos el motivo de tu retiro para ayudarnos a mejorar Piano Colombia."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeactivating}
                onClick={() => setShowDeactivateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200/80 text-xs text-blue-950 flex items-start gap-2.5 leading-relaxed">
              <span className="material-symbols-outlined text-[#0071BC] text-lg shrink-0 mt-0.5">verified_user</span>
              <span>
                {language === "en"
                  ? "Your profile and works will be unpublished from the public store immediately. Buyers who previously purchased your sheet music will continue to be able to download and consume their licensed copies."
                  : "Tu perfil y todas tus partituras se despublicarán inmediatamente de la tienda. Los usuarios que ya compraron tus obras podrán seguir descargándolas y consumiéndolas sin ningún problema."}
              </span>
            </div>

            <form onSubmit={handleConfirmSelfDeactivate} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-extrabold font-montserrat text-[#111C2D]">
                  {language === "en"
                    ? "Select the main reason for deactivating your account *"
                    : "Selecciona el motivo principal de la baja *"}
                </label>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {COMPOSER_SELF_DEACTIVATION_REASONS.map((opt) => {
                    const selected = deactivateReasonCode === opt.code;
                    return (
                      <label
                        key={opt.code}
                        className={`flex items-center gap-3 p-3 rounded-xl border text-xs cursor-pointer transition ${
                          selected
                            ? "bg-rose-50/80 border-rose-400 text-[#111C2D] font-bold shadow-2xs"
                            : "bg-[#F0F3FF]/50 border-black/5 text-[#4C4546] hover:bg-[#F0F3FF]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="self_deactivation_reason"
                          value={opt.code}
                          checked={selected}
                          onChange={() => {
                            setDeactivateReasonCode(opt.code);
                            setDeactivateError(null);
                          }}
                          className="w-4 h-4 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                        />
                        <span>{language === "en" ? opt.label_en : opt.label_es}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {deactivateReasonCode && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold font-montserrat text-[#111C2D]">
                    {deactivateReasonCode === "OTHER"
                      ? (language === "en" ? "Please specify your reason *" : "Por favor especifica el motivo *")
                      : (language === "en" ? "Additional comments (optional)" : "Comentarios adicionales (opcional)")}
                  </label>
                  <textarea
                    rows={3}
                    required={deactivateReasonCode === "OTHER"}
                    value={deactivateReasonDetail}
                    onChange={(e) => {
                      setDeactivateReasonDetail(e.target.value);
                      if (deactivateError) setDeactivateError(null);
                    }}
                    placeholder={
                      deactivateReasonCode === "OTHER"
                        ? (language === "en" ? "Write your reason here..." : "Escribe aquí el motivo de tu baja...")
                        : (language === "en" ? "Any feedback that can help us improve..." : "Cualquier detalle adicional que nos ayude a mejorar...")
                    }
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={deactivateConfirmed}
                  onChange={(e) => {
                    setDeactivateConfirmed(e.target.checked);
                    if (deactivateError) setDeactivateError(null);
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-amber-400 text-rose-600 focus:ring-rose-500 shrink-0 cursor-pointer"
                />
                <span className="leading-relaxed">
                  {language === "en"
                    ? "I confirm I want to deactivate my composer account, unpublish my profile and catalog from the store, and sign out of the Composer Portal."
                    : "Confirmo que deseo dar de baja mi cuenta de compositor, despublicar mi perfil y catálogo de la tienda y cerrar mi sesión en el Portal de Compositores."}
                </span>
              </label>

              {deactivateError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <span className="material-symbols-outlined text-base text-rose-600">error</span>
                  <span>{deactivateError}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isDeactivating}
                  onClick={() => setShowDeactivateModal(false)}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-[#111C2D] font-bold text-xs rounded-xl transition font-montserrat cursor-pointer disabled:opacity-50"
                >
                  {language === "en" ? "Cancel" : "Cancelar"}
                </button>
                <button
                  type="submit"
                  disabled={isDeactivating}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition shadow-md font-montserrat inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isDeactivating ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>{language === "en" ? "Deactivating..." : "Procesando baja..."}</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-base">person_off</span>
                      <span>{language === "en" ? "Confirm Deactivation" : "Confirmar Baja de Cuenta"}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmación para Enviar Perfil Activo a Revisión */}
      {showConfirmModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full border border-black/10 shadow-2xl space-y-6">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto border border-amber-200">
              <span className="material-symbols-outlined text-3xl">warning</span>
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-lg font-black font-montserrat text-[#111C2D]">
                {t("profile.confirm_modal_title", "¿Confirmas enviar a revisión tu perfil activo?")}
              </h3>
              <p className="text-xs text-[#4C4546] leading-relaxed font-medium">
                {t("profile.confirm_modal_desc", "Al enviar las modificaciones a revisión, tu cuenta pasará a estado PENDIENTE DE APROBACIÓN y tanto tu perfil público como todas tus partituras registradas se inactivarán temporalmente de la tienda pública hasta que un administrador revise y apruebe las modificaciones.")}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 py-3 px-4 bg-slate-100 hover:bg-slate-200 text-[#111C2D] font-bold text-xs rounded-xl transition font-montserrat"
              >
                {t("profile.confirm_modal_cancel", "Cancelar")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmModal(false);
                  executeSaveProfile(true);
                }}
                className="flex-1 py-3 px-4 bg-[#C1272D] hover:bg-[#a61f25] text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition shadow-md font-montserrat flex items-center justify-center gap-1.5"
              >
                <span className="material-symbols-outlined text-base">send</span>
                <span>{t("profile.confirm_modal_submit", "Sí, inactivar y enviar")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Lectura de Términos Legales */}
      {legalModalDoc && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-black/10 overflow-hidden">
            {/* Modal Header */}
            <div className="p-6 border-b border-black/5 flex items-center justify-between bg-[#F0F3FF]/70">
              <div className="space-y-0.5">
                <span className="text-[10px] font-bold font-montserrat text-[#0071BC] uppercase tracking-wider">
                  {language === "en" ? "Legal Agreement • Piano Colombia" : "Acuerdo Editorial • Piano Colombia"}
                </span>
                <h3 className="text-base sm:text-lg font-black font-montserrat text-[#111C2D]">
                  {language === "en" ? legalModalDoc.title_en : legalModalDoc.title_es}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLegalModalDoc(null)}
                className="w-9 h-9 rounded-full bg-white hover:bg-black/5 text-[#111C2D] flex items-center justify-center transition border border-black/10 cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs sm:text-sm text-[#4C4546] leading-relaxed whitespace-pre-line font-normal">
              {language === "en" ? legalModalDoc.content_en : legalModalDoc.content_es}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-black/5 flex justify-end bg-slate-50">
              <button
                type="button"
                onClick={() => {
                  setLegalModalDoc(null);
                  setAgreeTerms(true);
                }}
                className="px-6 py-2.5 bg-[#0071BC] hover:bg-[#005c99] text-white font-bold text-xs uppercase tracking-wider rounded-xl transition font-montserrat cursor-pointer mr-2"
              >
                {language === "en" ? "Acknowledge & Accept Terms" : "Entendido y Aceptar Términos"}
              </button>
              <button
                type="button"
                onClick={() => setLegalModalDoc(null)}
                className="px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-[#111C2D] font-bold text-xs uppercase tracking-wider rounded-xl transition font-montserrat cursor-pointer"
              >
                {language === "en" ? "Close" : "Cerrar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
