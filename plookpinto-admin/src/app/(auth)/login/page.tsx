"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  Lock,
  Mail,
  AlertCircle,
  Loader2,
  Leaf,
  Eye,
  EyeOff,
  LogIn,
  ShieldCheck,
} from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("plookpinto@admin.com");
  const [password, setPassword] = useState("admin123");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMsg(
          error.message === "Invalid login credentials"
            ? "Invalid email or password. Please verify your admin credentials."
            : error.message
        );
        setLoading(false);
        return;
      }

      if (data.session) {
        router.push("/");
        router.refresh();
      }
    } catch {
      setErrorMsg("Unable to connect to Supabase authentication server. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden"
      style={{
        background: "linear-gradient(180deg, #F8BBD0 0%, #FDE3EC 24%, #FFF1F5 46%, #F6F6F6 75%)",
      }}
    >
      {/* Top Bar */}
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between pt-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#2E7D32] text-white flex items-center justify-center shadow-sm">
            <Leaf className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#1B5E20] leading-tight">PlookPinto</div>
            <div className="text-[11px] font-medium text-[#666666]">Pinto Agri-Hub Console</div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/90 text-[#2E7D32] border border-[#C8E6C9]">
          <span className="w-2 h-2 rounded-full bg-[#2E7D32]" />
          Supabase Live
        </span>
      </header>

      {/* Main Centered Botanical Card */}
      <main className="my-auto py-8 flex items-center justify-center z-10 w-full px-2">
        <div className="w-full max-w-md bg-white border border-[#E5EAE5] rounded-3xl p-8 shadow-sm">
          {/* Botanical Brand Emblem */}
          <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-[#E8F5E9] border border-[#C8E6C9] flex items-center justify-center text-[#2E7D32]">
            <Leaf className="w-8 h-8" />
          </div>

          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[#1F1F1F]">
              Pinto Agri-Hub
            </h1>
            <p className="text-xs text-[#666666] mt-1.5 font-medium">
              Sign in with your Supabase administrator account
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3 rounded-xl bg-[#FEECEB] border border-[#FECACA] text-[#D92D20] text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D92D20]" />
              <div>{errorMsg}</div>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                Admin Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#2E7D32]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="plookpinto@admin.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder-[#9E9E9E] focus:outline-none focus:bg-white focus:border-[#2E7D32] transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#2E7D32]" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder-[#9E9E9E] focus:outline-none focus:bg-white focus:border-[#2E7D32] transition"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#666666] hover:text-[#2E7D32] transition cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-1">
              <label className="flex items-center gap-2 text-[#424242] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-[#C8E6C9] accent-[#2E7D32] cursor-pointer"
                />
                <span>Keep me signed in</span>
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#2E7D32] font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Direct Auth
              </span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-[#2E7D32] text-white font-semibold hover:bg-[#1B5E20] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 text-sm mt-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Sign In to Pinto Agri-Hub</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-[#EEEEEE] text-center text-[11px] text-[#666666]">
            Admin portal connected to live PlookPinto Supabase database
          </div>
        </div>
      </main>

      <footer className="text-center text-[11px] text-[#666666] pb-2">
        PlookPinto School Marketplace · Pinto Agri-Hub
      </footer>
    </div>
  );
}
