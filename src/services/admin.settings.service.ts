// src/services/adminSettings.service.ts
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import type {
  GlobalPlatformSettings,
  AdminPersonalSettings,
} from "../types/settings.types";

const GLOBAL_SETTINGS_DOC = doc(db, "appSettings", "globalPlatform");

const INITIAL_GLOBAL_SETTINGS = {
  limits: {
    maxAccountBalanceUSD: 1000000,
    maxWithdrawalAmountUSD: 50000,
    minWithdrawalAmountUSD: 50,
    maxDailyWithdrawalAmountUSD: 100000,
    maxTradeSizeUSD: 100000,
  },
  trading: {
    tradingEnabled: true,
    globalMaxLeverage: 100,
    defaultLeverage: 10,
    tradingFeePercentage: 0.1,
    maintenanceFeePercentage: 0,
  },
  kycAndSecurity: {
    requireKYCForWithdrawal: true,
    requireKYCForTrading: false,
    enforce2FAForWithdrawals: true,
    sessionTimeoutMinutesGlobal: 30,
    maxFailedLoginAttempts: 5,
    minAgeForAccount: 18,
  },
  fees: {
    depositFeePercentage: 0,
    withdrawalFeeFlatUSD: 5,
    withdrawalFeePercentage: 1,
  },
  blockchainNetworkMode: "mainnet" as const,
  maintenanceMode: false,
};

const readRequiredDoc = async <T>(
  docRef: ReturnType<typeof doc>,
  label: string,
): Promise<T> => {
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    throw new Error(`${label} could not be loaded from the database.`);
  }
  return snap.data() as T;
};

// ─── GLOBAL SETTINGS ───

export const getGlobalSettings = async (): Promise<GlobalPlatformSettings> => {
  const snap = await getDoc(GLOBAL_SETTINGS_DOC);
  if (snap.exists()) {
    return snap.data() as GlobalPlatformSettings;
  }

  await setDoc(GLOBAL_SETTINGS_DOC, {
    ...INITIAL_GLOBAL_SETTINGS,
    updatedAt: serverTimestamp(),
  });

  return readRequiredDoc<GlobalPlatformSettings>(
    GLOBAL_SETTINGS_DOC,
    "Global platform settings",
  );
};

export const updateGlobalSettings = async (
  updates: Partial<GlobalPlatformSettings>,
): Promise<void> => {
  await setDoc(
    GLOBAL_SETTINGS_DOC,
    {
      ...updates,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
};

// ─── ADMIN PERSONAL SETTINGS ───

export const getAdminPersonalSettings = async (
  adminId: string,
): Promise<AdminPersonalSettings> => {
  const docRef = doc(db, "users", adminId, "settings", "adminPersonal");
  const snap = await getDoc(docRef);
  if (snap.exists()) {
    return snap.data() as AdminPersonalSettings;
  }

  const [userSnap, prefsSnap] = await Promise.all([
    getDoc(doc(db, "users", adminId)),
    getDoc(doc(db, "users", adminId, "settings", "preferences")),
  ]);
  const profile = userSnap.data() || {};
  const prefs = prefsSnap.data() || {};

  await setDoc(docRef, {
    sessionTimeout: prefs.sessionTimeout ?? 30,
    displayName: profile.fullName || prefs.displayName || "",
    language: prefs.language || "en",
    timezone: prefs.timezone || "UTC",
    preferredCurrency: prefs.preferredCurrency || "USD",
    dateFormat: prefs.dateFormat || "MM/DD/YYYY",
    numberFormat: prefs.numberFormat || "1,234.56",
    dashboardLayout: "detailed",
    autoRefreshDashboard: true,
    adminAlerts: {
      kycSubmissions: true,
      largeWithdrawals: true,
      systemErrors: true,
      userReports: true,
      securityBreaches: true,
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return readRequiredDoc<AdminPersonalSettings>(
    docRef,
    "Admin personal settings",
  );
};

export const updateAdminPersonalSettings = async (
  adminId: string,
  updates: Partial<AdminPersonalSettings>,
): Promise<void> => {
  const docRef = doc(db, "users", adminId, "settings", "adminPersonal");
  await setDoc(
    docRef,
    {
      ...updates,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
};
