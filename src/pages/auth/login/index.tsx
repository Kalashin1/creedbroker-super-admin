/* eslint-disable @typescript-eslint/no-explicit-any */
// src/pages/auth/Login.tsx
import React, { useState } from "react";
import {
  logLoginActivity,
  createSession,
} from "../../../services/security.service";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Check,
  Loader2,
  Fingerprint,
} from "lucide-react";

import {
  AuthLayout,
  BrandingPanel,
  MobileLogo,
  Field,
  inputClass,
} from "../components/";
import { triggerSecurityAlert } from "../../../services/alert.service";
import { signIn, signOut, AuthError } from "../../../services/auth.service";
import { createNotification } from "../../../services/notification.service";
import { auth } from "../../../lib/firebase";
import { SCREENS } from "../../../navigation/constants";

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────
interface FormData {
  email: string;
  password: string;
  rememberMe: boolean;
}
type FormErrors = Partial<Record<keyof FormData, string>>;

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────
const Login: React.FC = () => {
  const navigate = useNavigate();
  // const location = useLocation();
  const redirectTo = "/dashboard";
  // || (location.state as any)?.from?.pathname

  // ─── Initial Login State ───
  const [formData, setFormData] = useState<FormData>({
    email: "",
    password: "",
    rememberMe: false,
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const completeLogin = async (uid: string, email?: string | null) => {
    await triggerSecurityAlert(uid, "login", "Successful login", {
      email,
      userAgent: navigator.userAgent,
    });
    await logLoginActivity(uid, "success");
    const sessionId = await createSession(uid);
    localStorage.setItem("currentSessionId", sessionId);
    try {
      await createNotification(uid, {
        title: "New Login Detected",
        message: `You successfully signed in from a new device or browser.`,
        category: "security",
        type: "info",
        priority: "normal",
        actionUrl: "/dashboard/security",
        sendEmail: false,
      });
    } catch (notifyErr) {
      console.warn("Failed to create login notification:", notifyErr);
    }
    toast.success("Welcome back!");
    navigate(redirectTo, { replace: true });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
    if (errors[name as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    }
  };

  const validate = (): boolean => {
    const newErrors: FormErrors = {};
    if (!formData.email.trim()) newErrors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email))
      newErrors.email = "Please enter a valid email";

    if (!formData.password) newErrors.password = "Password is required";
    else if (formData.password.length < 8)
      newErrors.password = "Password must be at least 8 characters";

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      // 🆕 Step 1: Authenticate user
      const user = await signIn(formData.email.trim(), formData.password);
      await completeLogin(user.uid, user.email || formData.email.trim());
    } catch (err) {
      if (auth.currentUser) {
        try {
          await signOut();
        } catch {
          // Keep the original login error visible.
        }
      }
      if (err instanceof AuthError) {
        if (
          err.code === "auth/invalid-credential" ||
          err.code === "auth/wrong-password" ||
          err.code === "auth/user-not-found"
        ) {
          setErrors({ password: err.message });
        } else if (err.code === "auth/user-disabled") {
          setErrors({ email: err.message });
        }
        toast.error(err.message);
      } else if (err instanceof Error && err.message) {
        toast.error(err.message);
      } else {
        toast.error("Failed to sign in. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Initial Login Screen ───
  return (
    <AuthLayout>
      <BrandingPanel
        badge={
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-4 py-1.5 text-xs font-medium text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            Markets open · +2.4% today
          </div>
        }
        headline={
          <>
            Welcome back to{" "}
            <span className="bg-linear-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
              precision
            </span>{" "}
            investing.
          </>
        }
        description="Pick up right where you left off. Your portfolio, insights, and opportunities are one sign-in away."
      />

      <main className="flex w-full lg:w-1/2 xl:w-[45%] items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <MobileLogo />

          <div className="mb-8">
            <h2 className="text-3xl font-bold tracking-tight text-white">
              Sign in to your account
            </h2>
            <p className="mt-2 text-slate-400">
              Enter your credentials to access your dashboard.
            </p>
          </div>

          <div className="mb-6 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-300">
            <Fingerprint className="h-3.5 w-3.5" />
            <span>Protected by 256-bit SSL encryption</span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <Field
              label="Email address"
              icon={<Mail className="h-4 w-4" />}
              error={errors.email}
            >
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="you@example.com"
                autoComplete="email"
                className={inputClass(!!errors.email)}
              />
            </Field>

            <Field
              label="Password"
              icon={<Lock className="h-4 w-4" />}
              error={errors.password}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-slate-400 hover:text-white transition"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              }
            >
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                value={formData.password}
                onChange={handleChange}
                placeholder="Enter your password"
                autoComplete="current-password"
                className={inputClass(!!errors.password)}
              />
            </Field>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2.5 cursor-pointer group">
                <div className="relative">
                  <input
                    type="checkbox"
                    name="rememberMe"
                    checked={formData.rememberMe}
                    onChange={handleChange}
                    className="peer sr-only"
                  />
                  <div className="h-4.5 w-4.5 rounded-md border border-slate-700 bg-slate-900 transition peer-checked:border-emerald-500 peer-checked:bg-emerald-500 flex items-center justify-center">
                    {formData.rememberMe && (
                      <Check
                        className="h-3 w-3 text-slate-950"
                        strokeWidth={3}
                      />
                    )}
                  </div>
                </div>
                <span className="text-sm text-slate-400 group-hover:text-slate-300 transition">
                  Remember me
                </span>
              </label>

              <Link
                to={SCREENS.FORGOT_PASSWORD}
                className="text-sm font-medium text-emerald-400 hover:text-emerald-300 transition"
              >
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="group flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-emerald-500 to-cyan-500 px-6 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:shadow-emerald-500/40 hover:brightness-110 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-400">
            Need an admin account?{" "}
            <Link
              to={SCREENS.REGISTER}
              className="font-semibold text-emerald-400 hover:text-emerald-300 transition"
            >
              Create one
            </Link>
          </p>
          <p className="mt-3 text-center text-[11px] text-slate-600">
            By signing in, you agree to our Terms of Service and Privacy Policy.
          </p>
        </div>
      </main>
    </AuthLayout>
  );
};

export default Login;
