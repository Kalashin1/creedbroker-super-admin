// src/services/security.service.ts
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
  where,
  // where,
} from "firebase/firestore";
import {
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  // sendEmailVerification,
} from "firebase/auth";
import { db, auth } from "../lib/firebase";
import type {
  SecuritySettings,
  LoginActivity,
  ActiveSession,
  EmailOTP,
} from "../types/security.types";

const getSecuritySettingsDoc = (userId: string) =>
  doc(db, "users", userId, "security", "settings");
const getLoginActivityCollection = (userId: string) =>
  collection(db, "users", userId, "loginActivity");
const getActiveSessionsCollection = (userId: string) =>
  collection(db, "users", userId, "sessions");
const getEmailOTPDoc = (userId: string) =>
  doc(db, "users", userId, "security", "emailOTP");

// ═══════════════════════════════════════════════════════════
// PASSWORD
// ═══════════════════════════════════════════════════════════

export const changeUserPassword = async (
  currentPassword: string,
  newPassword: string,
): Promise<void> => {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error("No user logged in");

  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
};

// ═══════════════════════════════════════════════════════════
// SECURITY SETTINGS
// ═══════════════════════════════════════════════════════════

export const fetchSecuritySettings = async (
  userId: string,
): Promise<SecuritySettings> => {
  const defaultSettings: SecuritySettings = {
    emailNotifications: true,
    loginAlerts: true,
    withdrawalAlerts: true,
    withdrawalWhitelist: false,
    twoFactorEnabled: false,
    sessionTimeout: 30,
  };

  try {
    const docRef = getSecuritySettingsDoc(userId);
    const snapshot = await getDoc(docRef);

    if (!snapshot.exists()) {
      await setDoc(docRef, {
        ...defaultSettings,
        updatedAt: serverTimestamp(),
      });
      return defaultSettings;
    }

    const data = snapshot.data();
    return {
      emailNotifications: data.emailNotifications ?? true,
      loginAlerts: data.loginAlerts ?? true,
      withdrawalAlerts: data.withdrawalAlerts ?? true,
      withdrawalWhitelist: data.withdrawalWhitelist ?? false,
      twoFactorEnabled: data.twoFactorEnabled ?? false,
      antiPhishingCode: data.antiPhishingCode,
      sessionTimeout: data.sessionTimeout ?? 30,
    };
  } catch (error) {
    console.error("Error fetching security settings:", error);
    return defaultSettings;
  }
};

export const updateSecuritySettings = async (
  userId: string,
  settings: Partial<SecuritySettings>,
): Promise<void> => {
  const docRef = getSecuritySettingsDoc(userId);
  await setDoc(
    docRef,
    {
      ...settings,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
};

export const setTwoFactorEnabled = async (
  userId: string,
  enabled: boolean,
): Promise<void> => {
  await fetchSecuritySettings(userId);
  await updateSecuritySettings(userId, { twoFactorEnabled: enabled });
};

// ═══════════════════════════════════════════════════════════
// EMAIL OTP (2FA)
// ═══════════════════════════════════════════════════════════

const generateOTP = (): string => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

export const sendEmailOTP = async (
  userId: string,
  email: string,
): Promise<string> => {
  const code = generateOTP();
  const expiresAt = Timestamp.fromMillis(Date.now() + 10 * 60 * 1000);

  await setDoc(getEmailOTPDoc(userId), {
    code,
    expiresAt,
    attempts: 0,
    verified: false,
    createdAt: serverTimestamp(),
  });

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("You must be signed in to send a verification code");
  }

  const idToken = await currentUser.getIdToken();
  const otpApiBase = (import.meta.env.VITE_OTP_API_URL || "").replace(/\/$/, "");
  const otpEndpoint = otpApiBase ? `${otpApiBase}/api/send-otp` : "/api/send-otp";
  const response = await fetch(otpEndpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    email?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || "Failed to send verification email");
  }

  return data.email || email;
};

export const verifyEmailOTP = async (
  userId: string,
  code: string,
): Promise<boolean> => {
  const otpRef = getEmailOTPDoc(userId);
  const snapshot = await getDoc(otpRef);

  if (!snapshot.exists()) {
    throw new Error("No OTP found");
  }

  const data = snapshot.data() as EmailOTP;

  const now = new Date();
  const expiresAt = data.expiresAt?.toDate?.() ?? new Date(0);
  if (now > expiresAt) {
    throw new Error("OTP expired");
  }

  // Check attempts (max 5)
  if (data.attempts >= 5) {
    throw new Error("Too many attempts");
  }

  // Verify code
  if (data.code === code) {
    await updateDoc(otpRef, { verified: true });
    return true;
  } else {
    await updateDoc(otpRef, { attempts: data.attempts + 1 });
    return false;
  }
};

export const enable2FAWithEmailOTP = async (
  userId: string,
  code: string,
): Promise<void> => {
  const isValid = await verifyEmailOTP(userId, code);
  if (!isValid) {
    throw new Error("Invalid OTP");
  }
  await updateSecuritySettings(userId, { twoFactorEnabled: true });
};

export const disable2FA = async (userId: string): Promise<void> => {
  await updateSecuritySettings(userId, { twoFactorEnabled: false });
};

// ═══════════════════════════════════════════════════════════
// LOGIN ACTIVITY & SESSIONS
// ═══════════════════════════════════════════════════════════

const getDeviceInfo = () => {
  const ua = navigator.userAgent;
  const browser = ua.includes("Chrome")
    ? "Chrome"
    : ua.includes("Firefox")
      ? "Firefox"
      : ua.includes("Safari")
        ? "Safari"
        : "Unknown";
  const os = ua.includes("Windows")
    ? "Windows"
    : ua.includes("Mac")
      ? "macOS"
      : ua.includes("Linux")
        ? "Linux"
        : ua.includes("Android")
          ? "Android"
          : ua.includes("iOS")
            ? "iOS"
            : "Unknown";
  const device =
    ua.includes("Mobile") || ua.includes("Android") || ua.includes("iPhone")
      ? "Mobile"
      : "Desktop";

  return { browser, os, device };
};

type ClientNetworkInfo = {
  ip: string;
  location: string;
};

const UNKNOWN_NETWORK: ClientNetworkInfo = {
  ip: "Unknown",
  location: "Unknown",
};

let networkInfoPromise: Promise<ClientNetworkInfo> | null = null;

const fetchJson = async (url: string): Promise<any | null> => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
};

// The browser cannot read its public IP. Ask a lookup service at login time.
const fetchClientNetworkInfo = async (): Promise<ClientNetworkInfo> => {
  const data = await fetchJson("https://ipwho.is/");
  if (data?.success && data.ip) {
    const location = [data.city, data.region, data.country]
      .filter(Boolean)
      .join(", ");
    return {
      ip: String(data.ip),
      location: location || "Unknown",
    };
  }

  const ipOnly = await fetchJson("https://api.ipify.org?format=json");
  if (ipOnly?.ip) {
    return { ip: String(ipOnly.ip), location: "Unknown" };
  }

  return UNKNOWN_NETWORK;
};

const getClientNetworkInfo = async (): Promise<ClientNetworkInfo> => {
  if (!networkInfoPromise) {
    networkInfoPromise = fetchClientNetworkInfo();
  }
  const info = await networkInfoPromise;
  if (info.ip === "Unknown") {
    networkInfoPromise = null;
  }
  return info;
};

export const logLoginActivity = async (
  userId: string,
  status: "success" | "failed" = "success",
): Promise<void> => {
  const { browser, os, device } = getDeviceInfo();
  const { ip, location } = await getClientNetworkInfo();

  await addDoc(getLoginActivityCollection(userId), {
    ip,
    device,
    browser,
    os,
    location,
    status,
    timestamp: serverTimestamp(),
  });

  // Check if login alerts are enabled
  const settings = await fetchSecuritySettings(userId);
  if (settings.loginAlerts && status === "success") {
    // TODO: Send login alert email
    console.log(`📧 Login alert sent to user ${userId}`);
  }
};

export const createSession = async (userId: string): Promise<string> => {
  const { browser, os, device } = getDeviceInfo();
  const { ip, location } = await getClientNetworkInfo();

  const docRef = await addDoc(getActiveSessionsCollection(userId), {
    device,
    browser,
    os,
    ip,
    location,
    lastActive: serverTimestamp(),
    isCurrent: true,
  });

  return docRef.id;
};

export const updateSessionActivity = async (
  userId: string,
  sessionId: string,
): Promise<void> => {
  const sessionRef = doc(getActiveSessionsCollection(userId), sessionId);
  await updateDoc(sessionRef, {
    lastActive: serverTimestamp(),
  });
};

export const fetchLoginActivity = async (
  userId: string,
  limitCount: number = 20,
): Promise<LoginActivity[]> => {
  try {
    const q = query(
      getLoginActivityCollection(userId),
      orderBy("timestamp", "desc"),
      limit(limitCount),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        ip: data.ip,
        device: data.device,
        browser: data.browser,
        os: data.os,
        location: data.location,
        timestamp: data.timestamp?.toDate() || new Date(),
        status: data.status,
      };
    });
  } catch (error) {
    console.error("Error fetching login activity:", error);
    return [];
  }
};

export const fetchActiveSessions = async (
  userId: string,
): Promise<ActiveSession[]> => {
  try {
    const q = query(
      getActiveSessionsCollection(userId),
      orderBy("lastActive", "desc"),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        device: data.device,
        browser: data.browser,
        os: data.os,
        ip: data.ip,
        location: data.location,
        lastActive: data.lastActive?.toDate() || new Date(),
        isCurrent: data.isCurrent || false,
      };
    });
  } catch (error) {
    console.error("Error fetching active sessions:", error);
    return [];
  }
};

export const revokeSession = async (
  userId: string,
  sessionId: string,
): Promise<void> => {
  await deleteDoc(doc(getActiveSessionsCollection(userId), sessionId));
};

export const revokeAllSessions = async (
  userId: string,
  currentSessionId: string,
): Promise<void> => {
  const sessions = await fetchActiveSessions(userId);
  const promises = sessions
    .filter((s) => s.id !== currentSessionId)
    .map((s) => deleteDoc(doc(getActiveSessionsCollection(userId), s.id)));
  await Promise.all(promises);
};

// ═══════════════════════════════════════════════════════════
// SESSION TIMEOUT CHECK
// ═══════════════════════════════════════════════════════════

export const checkSessionTimeout = async (
  userId: string,
  sessionId: string,
): Promise<boolean> => {
  const settings = await fetchSecuritySettings(userId);
  const sessionRef = doc(getActiveSessionsCollection(userId), sessionId);
  const snapshot = await getDoc(sessionRef);

  if (!snapshot.exists()) return false;

  const lastActive = snapshot.data().lastActive?.toDate();
  if (!lastActive) return false;

  const now = new Date();
  const diffMinutes = (now.getTime() - lastActive.getTime()) / (1000 * 60);

  return diffMinutes > settings.sessionTimeout;
};

export interface GlobalSecuritySettings {
  require2FAForWithdrawals: boolean;
  sessionTimeoutMinutes: number;
  maxFailedLoginAttempts: number;
  minWithdrawalAmountUSD: number;
  maintenanceMode: boolean;
  updatedAt: any;
}

export const getGlobalSecuritySettings =
  async (): Promise<GlobalSecuritySettings> => {
    const docRef = doc(db, "appSettings", "security");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as GlobalSecuritySettings;
    }

    await setDoc(docRef, {
      require2FAForWithdrawals: true,
      sessionTimeoutMinutes: 30,
      maxFailedLoginAttempts: 5,
      minWithdrawalAmountUSD: 50,
      maintenanceMode: false,
      updatedAt: serverTimestamp(),
    });

    const created = await getDoc(docRef);
    if (!created.exists()) {
      throw new Error("Global security settings could not be loaded from the database.");
    }
    return created.data() as GlobalSecuritySettings;
  };

export const updateGlobalSecuritySettings = async (
  settings: Partial<GlobalSecuritySettings>,
) => {
  const docRef = doc(db, "appSettings", "security");
  await setDoc(
    docRef,
    {
      ...settings,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
};

export const getSecurityAlerts = async (limitCount: number = 50) => {
  const q = query(
    collection(db, "securityAlerts"),
    orderBy("createdAt", "desc"),
    limit(limitCount),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
};

export const markAlertAsReviewed = async (alertId: string) => {
  await updateDoc(doc(db, "securityAlerts", alertId), { reviewed: true });
};

export const getPendingKYCUsers = async (limitCount: number = 50) => {
  const q = query(
    collection(db, "users"),
    where("kycStatus", "==", "pending"),
    orderBy("updatedAt", "desc"),
    limit(limitCount),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
};

export type KycFilterStatus = "pending" | "verified" | "rejected";

export const getKYCUsers = async (
  status: KycFilterStatus,
  limitCount: number = 50,
) => {
  const q = query(
    collection(db, "users"),
    where("kycStatus", "==", status),
    orderBy("updatedAt", "desc"),
    limit(limitCount),
  );

  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    console.error(`Error fetching ${status} KYC users:`, error);
    return [];
  }
};