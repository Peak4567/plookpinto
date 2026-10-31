"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  Lock,
  Mail,
  AlertCircle,
  Loader2,
  KeyRound,
  Eye,
  EyeOff,
  LogIn,
  X,
} from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("plookpinto@admin.com");
  const [password, setPassword] = useState("admin123");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Floating Toast Alert States
  const [showInfoToast, setShowInfoToast] = useState(true);
  const [showSuccessToast, setShowSuccessToast] = useState(true);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setErrorMsg(
          error.message === "Invalid login credentials"
            ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง (Invalid login credentials)"
            : error.message
        );
        setLoading(false);
        return;
      }

      if (data.session) {
        setShowSuccessToast(true);
        setTimeout(() => {
          router.push("/");
          router.refresh();
        }, 300);
      }
    } catch {
      setErrorMsg("เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#101010] text-[#F5F5F5] flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden select-none transition-colors duration-200">
      {/* Subtle Background Grid Pattern */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-20"
        style={{
          backgroundImage: `
            linear-gradient(to right, rgba(255, 255, 255, 0.04) 1px, transparent 1px),
            linear-gradient(to bottom, rgba(255, 255, 255, 0.04) 1px, transparent 1px)
          `,
          backgroundSize: "36px 36px",
        }}
      />

      {/* Top Header Bar */}
      <header className="h-6" />

      {/* Floating Dual Toast Alerts on Top-Right */}
      <div className="fixed top-8 right-4 sm:right-6 z-40 flex flex-col gap-2.5 pointer-events-auto">
        {showInfoToast && (
          <div
            role="status"
            className="bg-[#191919] border border-[#2A2A2A] border-b-2 border-b-[#5B8DEF] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-[280px] max-w-sm transition-all duration-200 shadow-none"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-5 h-5 rounded-full bg-[#5B8DEF] text-[#101010] flex items-center justify-center font-bold text-[11px] shrink-0">
                i
              </div>
              <span className="text-xs font-medium text-[#F5F5F5]">
                Your personal demo admin is ready.
              </span>
            </div>
            <button
              type="button"
              aria-label="Dismiss info toast"
              onClick={() => setShowInfoToast(false)}
              className="text-[#858585] hover:text-[#F5F5F5] p-0.5 rounded transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showSuccessToast && (
          <div
            role="status"
            className="bg-[#191919] border border-[#2A2A2A] border-b-2 border-b-[#45B887] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-[280px] max-w-sm transition-all duration-200 shadow-none"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-5 h-5 rounded-full bg-[#45B887] text-[#101010] flex items-center justify-center font-bold text-[11px] shrink-0">
                ✓
              </div>
              <span className="text-xs font-medium text-[#F5F5F5]">
                Successfully signed in!
              </span>
            </div>
            <button
              type="button"
              aria-label="Dismiss success toast"
              onClick={() => setShowSuccessToast(false)}
              className="text-[#858585] hover:text-[#F5F5F5] p-0.5 rounded transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Centered Floating Flat Card */}
      <main className="my-auto py-8 flex items-center justify-center z-10 w-full px-2">
        <div className="w-full max-w-md bg-[#191919] border border-[#2A2A2A] rounded-3xl p-8 transition-colors shadow-none">
          {/* Centered Top Key Badge Icon */}
          <div className="w-14 h-14 mx-auto mb-6 rounded-2xl bg-[#202020] border border-[#2A2A2A] flex items-center justify-center text-[#F5F5F5] shadow-none">
            <KeyRound className="w-6 h-6 text-[#F5F5F5]" />
          </div>

          {/* Title & Subtitle */}
          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[#F5F5F5]">
              Welcome Back
            </h1>
            <p className="text-xs text-[#858585] mt-1.5 font-medium">
              Please sign in to continue
            </p>
          </div>

          {/* Error Alert */}
          {errorMsg && (
            <div className="mb-5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <div>{errorMsg}</div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleLogin} className="space-y-4">
            {/* Email Address */}
            <div>
              <label className="block text-xs font-semibold text-[#B8B8B8] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#858585]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="plookpinto@admin.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#202020] border border-[#2A2A2A] text-xs sm:text-sm text-[#F5F5F5] placeholder-[#858585] focus:outline-none focus:border-[#45B887] transition shadow-none"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-semibold text-[#B8B8B8] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#858585]" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#202020] border border-[#2A2A2A] text-xs sm:text-sm text-[#F5F5F5] placeholder-[#858585] focus:outline-none focus:border-[#45B887] transition shadow-none"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#858585] hover:text-[#F5F5F5] transition cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me Checkbox */}
            <div className="flex items-center text-xs pt-1 pb-1">
              <label className="flex items-center gap-2 text-[#B8B8B8] hover:text-[#F5F5F5] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-[#2A2A2A] bg-[#202020] text-[#45B887] focus:ring-0 cursor-pointer"
                />
                <span>Remember me</span>
              </label>
            </div>

            {/* High-Contrast Sign In Button: Primary Button #E5E5E5 text #101010 */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-2xl bg-[#E5E5E5] text-[#101010] font-bold hover:bg-[#d4d4d4] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 text-sm shadow-none border border-transparent mt-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#101010]" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4 text-[#101010]" />
                  <span>Sign In</span>
                </>
              )}
            </button>
          </form>
        </div>
      </main>

      {/* Clean Bottom Spacer */}
      <div className="h-6" />
    </div>
  );
}
