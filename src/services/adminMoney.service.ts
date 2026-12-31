import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import type { DepositStatus } from "../types/deposit.types";
import type { WithdrawalStatus } from "../types/transaction.types";
import { assertWithdrawalApprovalAllowed } from "./platformRules.service";

const BALANCE_KEYS = ["usd", "btc", "eth", "bnb", "sol"] as const;
type BalanceKey = (typeof BALANCE_KEYS)[number];

const toBalanceKey = (currency?: string): BalanceKey => {
  const key = (currency || "usd").toLowerCase();
  return (BALANCE_KEYS as readonly string[]).includes(key)
    ? (key as BalanceKey)
    : "usd";
};

const readBalanceValue = (
  balance: Record<string, unknown> | undefined,
  key: BalanceKey,
): number => {
  const value = Number(balance?.[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
};

export const confirmPendingDeposit = async (
  depositId: string,
): Promise<void> => {
  const depositRef = doc(db, "deposits", depositId);

  await runTransaction(db, async (tx) => {
    const depositSnap = await tx.get(depositRef);
    if (!depositSnap.exists()) {
      throw new Error("Deposit not found");
    }

    const deposit = depositSnap.data();
    if (deposit.status !== "pending") {
      throw new Error("Only pending deposits can be confirmed");
    }

    const userId = deposit.userId as string;
    const amount = Number(deposit.amount || 0);
    if (!userId || !Number.isFinite(amount) || amount <= 0) {
      throw new Error("Deposit is missing a valid user or amount");
    }

    const userRef = doc(db, "users", userId);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) {
      throw new Error("User not found");
    }

    const key = toBalanceKey(deposit.currency);
    const current = readBalanceValue(userSnap.data()?.balance, key);

    tx.update(userRef, {
      [`balance.${key}`]: current + amount,
      updatedAt: serverTimestamp(),
      adminUpdated: true,
      adminUpdatedAt: serverTimestamp(),
    });
    tx.update(depositRef, {
      status: "confirmed" satisfies DepositStatus,
      confirmedAt: Date.now(),
    });
  });
};

export const rejectPendingDeposit = async (
  depositId: string,
  rejectionReason: string,
): Promise<void> => {
  const depositRef = doc(db, "deposits", depositId);

  await runTransaction(db, async (tx) => {
    const depositSnap = await tx.get(depositRef);
    if (!depositSnap.exists()) {
      throw new Error("Deposit not found");
    }
    if (depositSnap.data().status !== "pending") {
      throw new Error("Only pending deposits can be rejected");
    }

    tx.update(depositRef, {
      status: "rejected" satisfies DepositStatus,
      rejectionReason,
    });
  });
};

export const approvePendingWithdrawal = async (
  withdrawalId: string,
): Promise<void> => {
  const withdrawalRef = doc(db, "withdrawals", withdrawalId);
  const previewSnap = await getDoc(withdrawalRef);
  if (!previewSnap.exists()) {
    throw new Error("Withdrawal not found");
  }
  const preview = previewSnap.data();
  await assertWithdrawalApprovalAllowed({
    userId: preview.userId,
    amount: Number(preview.amount || 0),
    method: preview.method,
  });

  await runTransaction(db, async (tx) => {
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (!withdrawalSnap.exists()) {
      throw new Error("Withdrawal not found");
    }

    const withdrawal = withdrawalSnap.data();
    if (withdrawal.status !== "pending") {
      throw new Error("Only pending withdrawals can be approved");
    }

    const userId = withdrawal.userId as string;
    const amount = Number(withdrawal.amount || 0);
    if (!userId || !Number.isFinite(amount) || amount <= 0) {
      throw new Error("Withdrawal is missing a valid user or amount");
    }

    const userRef = doc(db, "users", userId);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) {
      throw new Error("User not found");
    }

    const current = readBalanceValue(userSnap.data()?.balance, "usd");
    if (current < amount) {
      throw new Error("Insufficient USD balance to approve this withdrawal");
    }

    tx.update(userRef, {
      "balance.usd": current - amount,
      updatedAt: serverTimestamp(),
      adminUpdated: true,
      adminUpdatedAt: serverTimestamp(),
    });
    tx.update(withdrawalRef, {
      status: "approved" satisfies WithdrawalStatus,
      processedAt: Date.now(),
    });
  });
};

export const rejectPendingWithdrawal = async (
  withdrawalId: string,
  rejectionReason: string,
): Promise<void> => {
  const withdrawalRef = doc(db, "withdrawals", withdrawalId);

  await runTransaction(db, async (tx) => {
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (!withdrawalSnap.exists()) {
      throw new Error("Withdrawal not found");
    }
    if (withdrawalSnap.data().status !== "pending") {
      throw new Error("Only pending withdrawals can be rejected");
    }

    tx.update(withdrawalRef, {
      status: "rejected" satisfies WithdrawalStatus,
      processedAt: Date.now(),
      rejectionReason,
    });
  });
};
