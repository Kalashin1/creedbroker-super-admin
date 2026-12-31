// src/services/admin.service.ts
import {
  collection,
  getDoc,
  getDocs,
  doc,
  updateDoc,
  serverTimestamp,
  query,
  orderBy,
  writeBatch,
  deleteField,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import type {
  AdminUser,
  AccountStatus,
  KYCStatus,
  UserRole,
} from "../types/admin.types";
import type { VerificationStatus } from "../types/user.types";

const USERS_COLLECTION = "users";

/**
 * Fetches all users from Firestore (admin-only operation).
 */
export const fetchAllUsers = async (): Promise<AdminUser[]> => {
  try {
    const q = query(
      collection(db, USERS_COLLECTION),
      orderBy("createdAt", "desc"),
    );
    const snapshot = await getDocs(q);

    return snapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        uid: data.uid || docSnap.id,
        fullName: data.fullName || "Unknown",
        email: data.email || "",
        phone: data.phone,
        country: data.country,
        role: (data.role as UserRole) || "client",
        emailVerified: data.emailVerified || false,
        kycStatus: (data.kycStatus as KYCStatus) || "none",
        accountStatus: (data.accountStatus as AccountStatus) || "active",
        balance: data.balance || { usd: 0, btc: 0, eth: 0, bnb: 0, sol: 0 },
        stats: data.stats || {
          totalInvestments: 0,
          totalInvested: 0,
          totalProfit: 0,
          totalWithdrawals: 0,
        },
        createdAt: data.createdAt?.toDate() || new Date(),
        lastLoginAt: data.lastLoginAt?.toDate(),
      };
    });
  } catch (error) {
    console.error("Error fetching users:", error);
    return [];
  }
};

/**
 * Updates a user's account status.
 */
export const updateUserStatus = async (
  userId: string,
  status: AccountStatus,
): Promise<void> => {
  await updateDoc(doc(db, USERS_COLLECTION, userId), {
    accountStatus: status,
    statusUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
};

export type VerificationSection = "identity" | "location" | "tax";

const sectionStatusFromKyc = (
  kycStatus: KYCStatus,
): VerificationStatus => {
  if (kycStatus === "verified") return "verified";
  if (kycStatus === "rejected") return "rejected";
  if (kycStatus === "pending") return "pending";
  return "not_started";
};

export const deriveOverallKycStatus = (verification: {
  identity?: { status?: string };
  location?: { status?: string };
  tax?: { status?: string };
} | null | undefined): KYCStatus => {
  const statuses = [
    verification?.identity?.status || "not_started",
    verification?.location?.status || "not_started",
    verification?.tax?.status || "not_started",
  ];

  if (statuses.every((status) => status === "verified")) return "verified";
  if (statuses.some((status) => status === "rejected")) return "rejected";
  if (statuses.some((status) => status === "pending" || status === "verified")) {
    return "pending";
  }
  return "none";
};

/**
 * Updates a user's overall KYC status and all three verification sections.
 */
export const updateUserKYC = async (
  userId: string,
  kycStatus: KYCStatus,
): Promise<void> => {
  const sectionStatus = sectionStatusFromKyc(kycStatus);
  await updateDoc(doc(db, USERS_COLLECTION, userId), {
    kycStatus,
    "verification.identity.status": sectionStatus,
    "verification.location.status": sectionStatus,
    "verification.tax.status": sectionStatus,
    kycUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
};

/**
 * Approves or rejects one verification section without changing the others.
 * Overall kycStatus becomes verified only when ID, address, and tax are all verified.
 */
export const updateVerificationSection = async (
  userId: string,
  section: VerificationSection,
  status: VerificationStatus,
): Promise<KYCStatus> => {
  const userRef = doc(db, USERS_COLLECTION, userId);
  await updateDoc(userRef, {
    [`verification.${section}.status`]: status,
    kycUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const snap = await getDoc(userRef);
  const overall = deriveOverallKycStatus(snap.data()?.verification);
  await updateDoc(userRef, {
    kycStatus: overall,
    updatedAt: serverTimestamp(),
  });
  return overall;
};

/**
 * Updates a user's role.
 */
export const updateUserRole = async (
  userId: string,
  role: UserRole,
): Promise<void> => {
  await updateDoc(doc(db, USERS_COLLECTION, userId), {
    role,
    updatedAt: serverTimestamp(),
  });
};

export const adminVerifyEmail = async (userId: string): Promise<void> => {
  await updateDoc(doc(db, "users", userId), {
    emailVerified: true,
    updatedAt: serverTimestamp(),
    adminUpdated: true,
    adminUpdatedAt: serverTimestamp(),
  });
};

export const adminMarkProfileComplete = async (
  userId: string,
  isComplete: boolean,
): Promise<void> => {
  await updateDoc(doc(db, "users", userId), {
    profileComplete: isComplete,
    updatedAt: serverTimestamp(),
    adminUpdated: true,
    adminUpdatedAt: serverTimestamp(),
  });
};

/**
 * Reactivates a deleted/deactivated account.
 */
export const adminReactivateAccount = async (userId: string): Promise<void> => {
  await updateDoc(doc(db, "users", userId), {
    accountStatus: "active",
    updatedAt: serverTimestamp(),
    adminUpdated: true,
    adminUpdatedAt: serverTimestamp(),
  });
};

/**
 * Resets a user's KYC status to 'none' so they can resubmit.
 */
export const adminResetKYC = async (userId: string): Promise<void> => {
  await updateDoc(doc(db, "users", userId), {
    kycStatus: "none",
    "verification.identity.status": "not_started",
    "verification.location.status": "not_started",
    "verification.tax.status": "not_started",
    updatedAt: serverTimestamp(),
    adminUpdated: true,
    adminUpdatedAt: serverTimestamp(),
  });
};

/** Reset all client KYC statuses and remove stored document references. */
export const adminResetAllClientKYC = async (): Promise<number> => {
  const snapshot = await getDocs(collection(db, USERS_COLLECTION));
  const clients = snapshot.docs.filter((userDoc) => {
    const role = userDoc.data().role;
    return role === "client" || !role;
  });

  for (let offset = 0; offset < clients.length; offset += 450) {
    const batch = writeBatch(db);
    clients.slice(offset, offset + 450).forEach((userDoc) => {
      batch.update(userDoc.ref, {
        kycStatus: "none",
        "verification.identity.status": "not_started",
        "verification.location.status": "not_started",
        "verification.tax.status": "not_started",
        "verification.identity.documents.govIdUrl": deleteField(),
        "verification.identity.documents.idDocumentBackUrl": deleteField(),
        "verification.identity.documents.govIdBackUrl": deleteField(),
        "verification.identity.documents.proofOfAddressUrl": deleteField(),
        "verification.identity.documents.selfieUrl": deleteField(),
        kycUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        adminUpdated: true,
        adminUpdatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }

  return clients.length;
};

/**
 * BULK ACTION: Apply a status change to multiple users at once.
 */
export const adminBulkUpdateStatus = async (
  userIds: string[],
  status: "active" | "restricted" | "blocked",
): Promise<{ success: number; failed: number }> => {
  let success = 0;
  let failed = 0;

  // Process in batches of 10 to avoid Firestore write limits
  const batchSize = 10;
  for (let i = 0; i < userIds.length; i += batchSize) {
    const batch = userIds.slice(i, i + batchSize);
    const promises = batch.map((uid) =>
      updateDoc(doc(db, "users", uid), {
        accountStatus: status,
        updatedAt: serverTimestamp(),
        adminUpdated: true,
        adminUpdatedAt: serverTimestamp(),
      })
        .then(() => success++)
        .catch(() => failed++),
    );
    await Promise.all(promises);
  }

  return { success, failed };
};
