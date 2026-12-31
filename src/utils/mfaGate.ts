const MFA_PENDING_KEY = "adminMfaPendingUid";
const MFA_PENDING_EMAIL_KEY = "adminMfaPendingEmail";

export const setMfaPending = (uid: string, email?: string): void => {
  localStorage.setItem(MFA_PENDING_KEY, uid);
  if (email) {
    localStorage.setItem(MFA_PENDING_EMAIL_KEY, email);
  }
};

export const clearMfaPending = (): void => {
  localStorage.removeItem(MFA_PENDING_KEY);
  localStorage.removeItem(MFA_PENDING_EMAIL_KEY);
};

export const getMfaPendingUid = (): string | null =>
  localStorage.getItem(MFA_PENDING_KEY);

export const getMfaPendingEmail = (): string | null =>
  localStorage.getItem(MFA_PENDING_EMAIL_KEY);

export const isMfaPendingFor = (uid: string | undefined | null): boolean =>
  !!uid && getMfaPendingUid() === uid;
