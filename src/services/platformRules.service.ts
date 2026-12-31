import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../lib/firebase";
import { fetchSecuritySettings } from "./security.service";

const asNumber = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

interface PaymentMethodRecord {
  id: string;
  name: string;
  category: string;
  asset?: string;
  enabled: boolean;
  minAmount: number;
  maxAmount: number;
}

const loadPlatformRules = async () => {
  const [platformSnap, securitySnap, methodsSnap] = await Promise.all([
    getDoc(doc(db, "appSettings", "globalPlatform")),
    getDoc(doc(db, "appSettings", "security")),
    getDocs(collection(db, "paymentMethods")),
  ]);

  if (!platformSnap.exists()) {
    throw new Error("Global platform settings are unavailable.");
  }

  const platform = platformSnap.data();
  const security = securitySnap.exists() ? securitySnap.data() : {};
  const methods: PaymentMethodRecord[] = methodsSnap.docs.map((methodDoc) => {
    const data = methodDoc.data();
    return {
      id: methodDoc.id,
      name: String(data.name || ""),
      category: String(data.category || ""),
      asset: typeof data.asset === "string" ? data.asset : undefined,
      enabled: data.enabled !== undefined ? Boolean(data.enabled) : true,
      minAmount: asNumber(data.minAmount),
      maxAmount: asNumber(data.maxAmount),
    };
  });

  return { platform, security, methods };
};

const findMethod = (
  methods: PaymentMethodRecord[],
  methodId: string,
): PaymentMethodRecord | undefined => {
  const normalized = methodId.toLowerCase();
  return (
    methods.find((method) => method.id === methodId) ||
    methods.find((method) => method.asset?.toLowerCase() === normalized) ||
    methods.find(
      (method) =>
        method.category === "bank" &&
        (normalized === "bank" || method.name.toLowerCase().includes("bank")),
    )
  );
};

export const assertWithdrawalApprovalAllowed = async (withdrawal: {
  userId: string;
  amount: number;
  method?: string;
}): Promise<void> => {
  const { platform, security, methods } = await loadPlatformRules();
  const limits = platform.limits || {};
  const kycAndSecurity = platform.kycAndSecurity || {};

  if (platform.maintenanceMode || security.maintenanceMode) {
    throw new Error("The platform is under maintenance.");
  }

  const methodId = String(withdrawal.method || "");
  const method = findMethod(methods, methodId);
  if (!method) {
    throw new Error("This withdrawal method is not available.");
  }
  if (!method.enabled) {
    throw new Error("This withdrawal method is currently disabled.");
  }

  const amount = Number(withdrawal.amount);
  const platformMin = Math.max(
    asNumber(limits.minWithdrawalAmountUSD),
    asNumber(security.minWithdrawalAmountUSD),
  );
  const min = Math.max(method.minAmount, platformMin);
  const maxCandidates = [
    method.maxAmount,
    asNumber(limits.maxWithdrawalAmountUSD),
  ].filter((value) => value > 0);
  const max = maxCandidates.length > 0 ? Math.min(...maxCandidates) : method.maxAmount;

  if (amount < method.minAmount || amount < min) {
    throw new Error(`Minimum withdrawal is ${min}.`);
  }
  if ((method.maxAmount > 0 && amount > method.maxAmount) || (max > 0 && amount > max)) {
    throw new Error(`Maximum withdrawal is ${max}.`);
  }

  const userSnap = await getDoc(doc(db, "users", withdrawal.userId));
  if (!userSnap.exists()) {
    throw new Error("User not found");
  }
  if (
    kycAndSecurity.requireKYCForWithdrawal &&
    userSnap.data()?.kycStatus !== "verified"
  ) {
    throw new Error("KYC verification is required before approving this withdrawal.");
  }

  const require2FA = Boolean(
    kycAndSecurity.enforce2FAForWithdrawals || security.require2FAForWithdrawals,
  );
  if (require2FA) {
    const userSecurity = await fetchSecuritySettings(withdrawal.userId);
    if (!userSnap.data()?.otpBypassEnabled && !userSecurity.twoFactorEnabled) {
      throw new Error(
        "Two-factor authentication is required before approving this withdrawal.",
      );
    }
  }
};

export const assertInvestmentApprovalAllowed = async (
  userId: string,
  amount: number,
): Promise<void> => {
  const { platform, security } = await loadPlatformRules();
  const limits = platform.limits || {};
  const trading = platform.trading || {};
  const kycAndSecurity = platform.kycAndSecurity || {};

  if (platform.maintenanceMode || security.maintenanceMode) {
    throw new Error("The platform is under maintenance.");
  }
  if (trading.tradingEnabled === false) {
    throw new Error("Trading is currently disabled.");
  }
  if (asNumber(limits.maxTradeSizeUSD) > 0 && amount > asNumber(limits.maxTradeSizeUSD)) {
    throw new Error(
      `Maximum trade size is $${asNumber(limits.maxTradeSizeUSD).toLocaleString()}.`,
    );
  }

  const userSnap = await getDoc(doc(db, "users", userId));
  if (!userSnap.exists()) {
    throw new Error("User not found");
  }
  if (
    kycAndSecurity.requireKYCForTrading &&
    userSnap.data()?.kycStatus !== "verified"
  ) {
    throw new Error("KYC verification is required before approving this investment.");
  }
};
