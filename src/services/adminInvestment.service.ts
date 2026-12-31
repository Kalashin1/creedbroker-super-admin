// src/services/adminInvestment.service.ts
import {
  collection,
  getDocs,
  getDoc,
  doc,
  updateDoc,
  serverTimestamp,
  query,
  orderBy,
  runTransaction,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import type {
  AdminInvestment,
  InvestmentStatus,
} from "../types/investment.types";
import { assertInvestmentApprovalAllowed } from "./platformRules.service";

const USERS_COLLECTION = "users";

/**
 * Fetches all investments from all users (admin-only operation).
 * Iterates through users and their investments subcollections.
 */
export const fetchAllInvestments = async (): Promise<AdminInvestment[]> => {
  try {
    const usersSnapshot = await getDocs(collection(db, USERS_COLLECTION));
    const allInvestments: AdminInvestment[] = [];

    for (const userDoc of usersSnapshot.docs) {
      const userData = userDoc.data();
      const investmentsRef = collection(
        db,
        USERS_COLLECTION,
        userDoc.id,
        "investments",
      );

      const investmentsSnapshot = await getDocs(
        query(investmentsRef, orderBy("createdAt", "desc")),
      );

      investmentsSnapshot.docs.forEach((invDoc) => {
        const data = invDoc.data();
        allInvestments.push({
          id: invDoc.id,
          userId: userDoc.id,
          userName: userData.fullName || "Unknown",
          userEmail: userData.email || "",
          packageId: data.packageId || "",
          packageName: data.packageName || "Unknown Package",
          tier: data.tier || "standard",
          amount: data.amount || 0,
          currency: data.currency || "USD",
          duration: data.duration || 0,
          roi: data.roi || 0,
          dailyProfit: data.dailyProfit || 0,
          totalProfit: data.totalProfit || 0,
          status: data.status || "pending",
          startDate: data.startDate?.toDate() || new Date(),
          endDate: data.endDate?.toDate(),
          completedAt: data.completedAt?.toDate(),
          createdAt: data.createdAt?.toDate() || new Date(),
        });
      });
    }

    // Sort by creation date (newest first)
    return allInvestments.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  } catch (error) {
    console.error("Error fetching investments:", error);
    return [];
  }
};

/**
 * Updates an investment's status.
 */
export const updateInvestmentStatus = async (
  userId: string,
  investmentId: string,
  status: InvestmentStatus,
  additionalData: Record<string, any> = {},
): Promise<void> => {
  const investmentRef = doc(
    db,
    USERS_COLLECTION,
    userId,
    "investments",
    investmentId,
  );

  if (status === "active") {
    const snapshot = await getDoc(investmentRef);
    if (!snapshot.exists()) {
      throw new Error("Investment not found");
    }
    await assertInvestmentApprovalAllowed(
      userId,
      Number(snapshot.data()?.amount || 0),
    );
  }

  await updateDoc(investmentRef, {
    status,
    statusUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...additionalData,
  });
};

/**
 * Adjusts an investment's profit manually (admin override).
 */
const creditUsdBalance = (
  currentUsd: number,
  amount: number,
): number => {
  const next = currentUsd + amount;
  return Number.isFinite(next) ? next : currentUsd;
};

/**
 * Completes an active investment and returns principal + profit to USD balance.
 */
export const completeInvestmentAndCredit = async (
  userId: string,
  investmentId: string,
): Promise<{ amount: number; totalProfit: number }> => {
  const investmentRef = doc(
    db,
    USERS_COLLECTION,
    userId,
    "investments",
    investmentId,
  );
  const userRef = doc(db, USERS_COLLECTION, userId);

  return runTransaction(db, async (tx) => {
    const investmentSnap = await tx.get(investmentRef);
    const userSnap = await tx.get(userRef);

    if (!investmentSnap.exists()) {
      throw new Error("Investment not found");
    }
    if (!userSnap.exists()) {
      throw new Error("User not found");
    }

    const investment = investmentSnap.data();
    if (investment.status !== "active") {
      throw new Error("Only active investments can be completed");
    }

    const amount = Number(investment.amount || 0);
    const totalProfit = Number(investment.totalProfit || 0);
    const payout = amount + totalProfit;
    const currentUsd = Number(userSnap.data()?.balance?.usd || 0);

    tx.update(userRef, {
      "balance.usd": creditUsdBalance(currentUsd, payout),
      updatedAt: serverTimestamp(),
      adminUpdated: true,
      adminUpdatedAt: serverTimestamp(),
    });
    tx.update(investmentRef, {
      status: "completed",
      completedAt: new Date(),
      statusUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { amount, totalProfit };
  });
};

/**
 * Cancels or rejects an investment and refunds the principal to USD balance.
 */
export const refundInvestmentAndClose = async (
  userId: string,
  investmentId: string,
  status: Extract<InvestmentStatus, "cancelled" | "rejected">,
): Promise<number> => {
  const investmentRef = doc(
    db,
    USERS_COLLECTION,
    userId,
    "investments",
    investmentId,
  );
  const userRef = doc(db, USERS_COLLECTION, userId);

  return runTransaction(db, async (tx) => {
    const investmentSnap = await tx.get(investmentRef);
    const userSnap = await tx.get(userRef);

    if (!investmentSnap.exists()) {
      throw new Error("Investment not found");
    }
    if (!userSnap.exists()) {
      throw new Error("User not found");
    }

    const investment = investmentSnap.data();
    const allowedStatuses =
      status === "rejected" ? ["pending"] : ["pending", "active"];
    if (!allowedStatuses.includes(investment.status)) {
      throw new Error(
        status === "rejected"
          ? "Only pending investments can be rejected"
          : "Only pending or active investments can be cancelled",
      );
    }

    const amount = Number(investment.amount || 0);
    const currentUsd = Number(userSnap.data()?.balance?.usd || 0);

    tx.update(userRef, {
      "balance.usd": creditUsdBalance(currentUsd, amount),
      updatedAt: serverTimestamp(),
      adminUpdated: true,
      adminUpdatedAt: serverTimestamp(),
    });
    tx.update(investmentRef, {
      status,
      statusUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return amount;
  });
};

/**
 * Adjusts an investment's profit manually (admin override).
 */
export const adjustInvestmentProfit = async (
  userId: string,
  investmentId: string,
  newProfit: number,
): Promise<void> => {
  const investmentRef = doc(
    db,
    USERS_COLLECTION,
    userId,
    "investments",
    investmentId,
  );

  await updateDoc(investmentRef, {
    totalProfit: newProfit,
    profitAdjustedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
};
