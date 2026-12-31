# Bugs and missing features

Last updated: 2026-12-24

This is the current admin-app list. Remove an item when it is fixed.

## High

1. **Blocked or deleted users can still sign in.** Login checks `role === "admin"` only. It never checks `accountStatus`. Delete only updates Firestore and leaves the Firebase Auth account in place.

2. **Production OTP sending is not finished.** The hosted admin app still needs a rebuild and redeploy so production login uses the updated Worker.

3. **The profile 2FA toggle no longer controls login.** Login always asks for an email OTP, even if the toggle is off. Turning 2FA off on the profile page does nothing at sign-in.

4. **Client KYC still does not queue address review, and tax can auto-verify.** ID submit can leave address `not_started`. Overall KYC is supposed to wait for ID, address, and tax, but leftover records can still show overall Verified while a section is incomplete. Kinanee John Samson was in that state earlier.

5. **Client deposits and investments still skip the admin queue.** The client deposit page does not create a `deposits` document. Client investments can be written as `active` immediately, so admin Activate/Reject rarely apply.

6. **Global settings are saved and then ignored.** Maintenance mode, fees, withdrawal limits, KYC-for-withdrawal, 2FA-for-withdrawal, and wallet freeze are not enforced. Settings also has no editor for `kycAndSecurity` or `maintenanceMode`.

## Medium

7. **Date mapping is still inconsistent.** Transactions do `new Date(createdAt)`, which breaks on Firestore timestamps. Investment fetch still returns `[]` if any date mapping throws. Withdrawal dates now fall back, but mixed timestamp/`Date.now()` data can still show the wrong time.

8. **Withdrawal rows can crash the table.** Search and render still call `bankName.toLowerCase()`, `accountNumber.toLowerCase()`, `netAmount.toFixed()`, and `accountNumber.slice()` with no guards.

9. **Wallets search crashes if `fullName` or `email` is missing.**

10. **Users without `createdAt` disappear** from Dashboard and Wallets because those queries use `orderBy("createdAt", "desc")`.

11. **Pending KYC can take down the Security page.** `getPendingKYCUsers` needs a composite index and has no fallback. It runs in `Promise.all`, so one failure blanks settings, alerts, and the blocked-user count too.

12. **Session timeout ignores the configured value.** The timer is hardcoded to 60 minutes.

13. **Remember me does nothing.**

14. **Login alerts and notification emails are still not sent.** OTP mail is the only email that actually goes out. `sendEmail: true` and login-alert code still stop at console logs.

15. **Recovery phrases can be put in a user notification.** Wallet tools decrypt the mnemonic and can include the 12 words in the notification body. Encryption also falls back to a hardcoded key because `VITE_ENCRYPTION_SECRET` is not set.

16. **Admin “verify email” only flips a Firestore flag.** Firebase Auth `emailVerified` stays unchanged.

17. **Bulk user actions do not refresh the table.**

18. **Support keeps one ticket per user.** Extra tickets overwrite earlier ones in the map.

19. **Package cards crash if min/max investment is missing.**

20. **AppBar search is a stub.** The field and ⌘K hint are not wired.

21. **OTP is stored in plaintext** in `users/{uid}/security/emailOTP`.

## Lower / leftover

22. **`KYCQueue` is unused.** Security only mounts `PendingKYCQueue`.

23. **Investment detail navigation is still a TODO.** View only shows a toast.

24. **Admin profile can spin forever** if the user document is missing.

25. **Branding still says VertexCapital** on login, the mobile logo, and the app bar, while the product is CreedMarket.

26. **Auth marketing numbers are still hardcoded.** That panel was left out of earlier data work.

27. **The client app is still not in this workspace**, so client-side KYC, deposit, and investment bugs cannot be fixed from here.

28. **Uncommitted local work is still sitting on the branch**, including the 2FA/OTP, notifications, portfolio, and Brevo changes.
