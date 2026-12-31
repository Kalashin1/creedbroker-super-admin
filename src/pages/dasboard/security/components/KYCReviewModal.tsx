// src/components/admin/security/KYCReviewModal.tsx
import React, { useState, useEffect } from "react";
import {
  X,
  IdCard,
  MapPin,
  Receipt,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import { toast } from "react-toastify";
import {
  updateUserKYC,
  updateVerificationSection,
  type VerificationSection,
} from "../../../../services/admin.service";
import { createNotification } from "../../../../services/notification.service";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../../../lib/firebase";
import type { VerificationStatus } from "../../../../types/user.types";
import { getSignedStoredFileUrl, isStoredFileReference } from "../../../../services/storage.service";

interface Props {
  user: { id: string; fullName: string; email: string };
  currentStatus?: string;
  onClose: () => void;
  onReviewed: () => void;
}

const SECTION_COPY: Record<
  VerificationSection,
  { title: string; approved: string; rejected: string }
> = {
  identity: {
    title: "ID Verification",
    approved: "Your ID verification has been approved.",
    rejected: "Your ID verification was rejected.",
  },
  location: {
    title: "Address Verification",
    approved: "Your address verification has been approved.",
    rejected: "Your address verification was rejected.",
  },
  tax: {
    title: "Tax Verification",
    approved: "Your tax verification has been approved.",
    rejected: "Your tax verification was rejected.",
  },
};

const statusClasses: Record<string, string> = {
  verified: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  pending: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  rejected: "bg-red-500/10 text-red-400 border-red-500/20",
  not_started: "bg-slate-500/10 text-slate-400 border-slate-500/20",
};

export const KYCReviewModal: React.FC<Props> = ({
  user,
  onClose,
  onReviewed,
}) => {
  const [userData, setUserData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [processingKey, setProcessingKey] = useState<string | null>(null);

  const openDocument = async (value: string) => {
    if (!isStoredFileReference(value)) {
      window.open(value, "_blank", "noopener,noreferrer");
      return;
    }
    const popup = window.open("about:blank", "_blank");
    try {
      const signedUrl = await getSignedStoredFileUrl(value, "inline");
      if (popup) popup.location.href = signedUrl;
      else window.location.href = signedUrl;
    } catch (error) {
      popup?.close();
      console.error("Could not open KYC document:", error);
      toast.error("Could not open this KYC document.");
    }
  };

  const loadUser = async () => {
    const snap = await getDoc(doc(db, "users", user.id));
    if (snap.exists()) setUserData(snap.data());
    setLoading(false);
  };

  useEffect(() => {
    loadUser();
  }, [user.id]);

  const notify = async (
    title: string,
    message: string,
    type: "success" | "error" | "warning" | "info",
  ) => {
    await createNotification(user.id, {
      title,
      message,
      category: "account",
      type,
      priority: "high",
      actionUrl: "/dashboard/kyc",
      sendEmail: true,
    });
  };

  const handleSectionAction = async (
    section: VerificationSection,
    status: Extract<VerificationStatus, "verified" | "rejected">,
  ) => {
    let reason = "";
    if (status === "rejected") {
      const entered = prompt("Reason for this rejection (shown to user):");
      if (entered === null) return;
      reason = entered || "Compliance review required";
    }

    setProcessingKey(`${section}-${status}`);
    try {
      const overall = await updateVerificationSection(user.id, section, status);
      const copy = SECTION_COPY[section];
      if (status === "verified") {
        await notify(
          `${copy.title} approved`,
          overall === "verified"
            ? `${copy.approved} All verification checks are complete and full access is unlocked.`
            : copy.approved,
          "success",
        );
      } else {
        await notify(
          `${copy.title} rejected`,
          `${copy.rejected} Reason: ${reason}. Please resubmit the required information.`,
          "error",
        );
      }
      toast.success(`${copy.title} ${status}`);
      await loadUser();
      onReviewed();
    } catch (err) {
      toast.error(`Failed to update ${SECTION_COPY[section].title}`);
    } finally {
      setProcessingKey(null);
    }
  };

  const handleOverallAction = async (newStatus: "verified" | "rejected" | "none") => {
    let reason = "";
    if (newStatus === "rejected" || newStatus === "none") {
      const entered = prompt("Reason for this action (shown to user):");
      if (entered === null) return;
      reason = entered || "Compliance review required";
    }

    setProcessingKey(`all-${newStatus}`);
    try {
      await updateUserKYC(user.id, newStatus);

      if (newStatus === "verified") {
        await notify(
          "KYC Approved",
          "Your ID, address, and tax verification have been approved. Full access unlocked.",
          "success",
        );
      } else if (newStatus === "rejected") {
        await notify(
          "KYC Rejected",
          `Your KYC was rejected. Reason: ${reason}. Please resubmit correct documents.`,
          "error",
        );
      } else {
        await notify(
          "KYC Revoked",
          `Your KYC verification has been revoked by an admin. Reason: ${reason}. Please resubmit.`,
          "warning",
        );
      }

      toast.success(`User KYC updated to ${newStatus}`);
      await loadUser();
      onReviewed();
    } catch (err) {
      toast.error("Failed to update KYC status");
    } finally {
      setProcessingKey(null);
    }
  };

  const v = userData?.verification || {};
  const docs = v.identity?.documents || {};
  const tax = v.tax || {};
  const identityStatus = v.identity?.status || "not_started";
  const locationStatus = v.location?.status || "not_started";
  const taxStatus = v.tax?.status || "not_started";
  const overallStatus = userData?.kycStatus || "none";
  const busy = !!processingKey || loading;

  const StatusBadge = ({ status }: { status: string }) => (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
        statusClasses[status] || statusClasses.not_started
      }`}
    >
      {status.replace("_", " ")}
    </span>
  );

  const DocumentPreview = ({
    title,
    url,
    icon: Icon,
  }: {
    title: string;
    url?: string;
    icon: any;
  }) => (
    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
      <div className="flex items-center gap-2 mb-3">
        <Icon className="h-4 w-4 text-slate-400" />
        <h4 className="text-sm font-semibold text-white">{title}</h4>
      </div>
      {url ? (
        <button
          type="button"
          onClick={() => void openDocument(url)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400 hover:text-cyan-300 transition"
        >
          View Document <ExternalLink className="h-3 w-3" />
        </button>
      ) : (
        <p className="text-xs text-slate-500 italic flex items-center gap-1">
          <AlertTriangle className="h-3 w-3" /> Not provided
        </p>
      )}
    </div>
  );

  const SectionActions = ({
    section,
    status,
  }: {
    section: VerificationSection;
    status: string;
  }) => (
    <div className="mt-4 flex gap-2">
      <button
        onClick={() => handleSectionAction(section, "rejected")}
        disabled={busy || status === "rejected"}
        className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 py-2 text-xs font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-50"
      >
        {processingKey === `${section}-rejected` ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <XCircle className="h-3.5 w-3.5" />
        )}
        Reject
      </button>
      <button
        onClick={() => handleSectionAction(section, "verified")}
        disabled={busy || status === "verified"}
        className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 py-2 text-xs font-semibold text-emerald-400 transition hover:bg-emerald-500/25 disabled:opacity-50"
      >
        {processingKey === `${section}-verified` ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5" />
        )}
        Approve
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl max-h-[90vh] overflow-y-auto custom-scroll">
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-800 bg-slate-900 px-6 py-4 z-10">
          <div>
            <h2 className="text-lg font-bold text-white">
              KYC Document Review
            </h2>
            <p className="text-xs text-slate-400">
              {user.fullName} • {user.email}
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-3">
                <p className="text-xs text-slate-400">Overall KYC status</p>
                <StatusBadge status={overallStatus === "none" ? "not_started" : overallStatus} />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/30 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <IdCard className="h-4 w-4 text-violet-400" /> ID Verification
                  </h3>
                  <StatusBadge status={identityStatus} />
                </div>
                <DocumentPreview
                  title="Government ID"
                  url={docs.govIdUrl}
                  icon={IdCard}
                />
                <SectionActions section="identity" status={identityStatus} />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/30 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-cyan-400" /> Address Verification
                  </h3>
                  <StatusBadge status={locationStatus} />
                </div>
                <DocumentPreview
                  title="Proof of Address"
                  url={docs.proofOfAddressUrl}
                  icon={MapPin}
                />
                <SectionActions section="location" status={locationStatus} />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/30 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-emerald-400" /> Tax Verification
                  </h3>
                  <StatusBadge status={taxStatus} />
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">
                        Tax ID / TIN
                      </p>
                      <p className="font-mono text-sm font-semibold text-white bg-slate-900/50 p-2 rounded border border-slate-800">
                        {tax.tin || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">
                        Tax Country
                      </p>
                      <p className="text-sm font-semibold text-white bg-slate-900/50 p-2 rounded border border-slate-800">
                        {tax.country || "—"}
                      </p>
                    </div>
                  </div>

                  {tax.documentUrl ? (
                    <a
                      href={tax.documentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-4 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/20 transition"
                    >
                      <Receipt className="h-4 w-4" />
                      View Tax Document
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20 p-3 rounded-lg">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      No tax document was uploaded by the user.
                    </div>
                  )}
                </div>
                <SectionActions section="tax" status={taxStatus} />
              </div>
            </>
          )}
        </div>

        <div className="sticky bottom-0 flex gap-3 border-t border-slate-800 bg-slate-900 px-6 py-4">
          {overallStatus === "verified" ? (
            <button
              onClick={() => handleOverallAction("none")}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 py-2.5 text-sm font-semibold text-amber-400 transition hover:bg-amber-500/20 disabled:opacity-50"
            >
              {processingKey === "all-none" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              )}
              Revoke all KYC
            </button>
          ) : (
            <>
              <button
                onClick={() => handleOverallAction("rejected")}
                disabled={busy}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 py-2.5 text-sm font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-50"
              >
                {processingKey === "all-rejected" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <XCircle className="h-4 w-4" />
                )}
                Reject all
              </button>
              <button
                onClick={() => handleOverallAction("verified")}
                disabled={busy}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-500/20 transition hover:shadow-emerald-500/40 disabled:opacity-50"
              >
                {processingKey === "all-verified" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Approve all
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
