import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
    AlertCircle,
    ArrowLeft,
    Building2,
    Check,
    CheckCircle2,
    Clock,
    Eye,
    EyeOff,
    Lock,
    Mail,
    MapPin,
    RefreshCw,
    ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useParams } from "react-router-dom";
import AnimatedEntrance from "../../components/motion/AnimatedEntrance";
import { api } from "../../lib/api";
import AgriLogo from "../../assets/sariaya-agri-logo.jpg";

/**
 * Reset Password Page
 * Aligned with FarmPass Design System (Design.MD) and LoginPage split layout.
 */
export default function ResetPasswordPage() {
    const { uid, token } = useParams();

    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState("");

    // Page states: "form" | "success" | "expired"
    const [viewState, setViewState] = useState(!uid || !token ? "expired" : "form");

    // Inline "Request a new link" state for expired/invalid links
    const [recoveryEmail, setRecoveryEmail] = useState("");
    const [isSendingRecovery, setIsSendingRecovery] = useState(false);
    const [recoverySent, setRecoverySent] = useState(false);
    const [recoveryCooldown, setRecoveryCooldown] = useState(0);
    const [recoveryError, setRecoveryError] = useState("");

    useEffect(() => {
        if (recoveryCooldown <= 0) return;
        const interval = setInterval(() => {
            setRecoveryCooldown((prev) => prev - 1);
        }, 1000);
        return () => clearInterval(interval);
    }, [recoveryCooldown]);

    const hasMinLength = password.length >= 8;
    const isNotNumericOnly = password.length > 0 && !/^\d+$/.test(password);
    const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
    const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;
    const canSubmit = hasMinLength && isNotNumericOnly && passwordsMatch && !isSubmitting;

    const handleResetSubmit = async (event) => {
        event.preventDefault();
        if (password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }
        setIsSubmitting(true);
        setError("");
        try {
            await api.post("/password-reset/confirm/", { uid, token, password });
            toast.success("Password Reset", {
                description: "Your password has been updated. You can now sign in.",
            });
            setViewState("success");
        } catch (requestError) {
            const data = requestError.response?.data;
            if (Array.isArray(data?.password) && data.password.length > 0) {
                setError(data.password.join(" "));
            } else {
                const detail = data?.detail || "This password reset link is invalid or expired.";
                setError(detail);
                if (
                    requestError.response?.status === 400 &&
                    !data?.password
                ) {
                    setViewState("expired");
                }
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRequestNewLink = async (event) => {
        event.preventDefault();
        if (recoveryCooldown > 0 || isSendingRecovery) return;
        setIsSendingRecovery(true);
        setRecoveryError("");
        try {
            const response = await api.post("/password-reset/", { email: recoveryEmail.trim() });
            toast.success("Check Your Email", { description: response.data.detail });
            setRecoverySent(true);
            setRecoveryCooldown(60);
        } catch (requestError) {
            const detail =
                requestError.response?.data?.detail ||
                requestError.response?.data?.error ||
                requestError.response?.data?.email?.[0] ||
                "Could not send the reset email. Please try again.";
            setRecoveryError(detail);
            toast.error("Reset Request Failed", { description: detail });
        } finally {
            setIsSendingRecovery(false);
        }
    };

    return (
        <div className="min-h-screen flex flex-col md:flex-row bg-white font-sans">
            {/* Left Side: Brand Panel */}
            <div className="hidden md:flex md:w-5/12 bg-green-700 p-12 flex-col justify-between text-white border-r border-stone-200">
                <div>
                    <Link
                        to="/"
                        className="flex items-center gap-3 mb-10 hover-only:hover:opacity-90 transition-opacity duration-150 ease-smooth motion-reduce:transition-none w-fit"
                        title="Return to FarmPass Landing Page"
                    >
                        <img
                            src={AgriLogo}
                            alt="Sariaya Agriculture Logo"
                            className="w-10 h-10 rounded-full object-cover border border-white/30"
                        />
                        <div>
                            <span className="text-white font-black text-2xl tracking-tighter uppercase">
                                Farm<span className="text-green-200">Pass</span>
                            </span>
                            <p className="text-[10px] font-black uppercase tracking-widest text-green-100">
                                Municipality of Sariaya
                            </p>
                        </div>
                    </Link>

                    <AnimatedEntrance className="space-y-4 max-w-sm">
                        <h2 className="text-3xl font-black text-white leading-tight uppercase tracking-tight">
                            Account <br />
                            Recovery
                        </h2>
                        <p className="text-green-50 text-sm font-normal leading-relaxed">
                            Choose a strong, unique password to protect your FarmPass permit applications, payment records, and inspection history.
                        </p>
                    </AnimatedEntrance>

                    {/* Operational Details */}
                    <div className="mt-12 space-y-3 max-w-sm text-xs">
                        <div className="flex gap-3 items-start p-3 bg-white/10 border border-white/20 rounded-lg">
                            <Building2 className="text-green-100 flex-shrink-0 mt-0.5" size={16} />
                            <div>
                                <p className="font-bold text-white uppercase tracking-tight text-[11px]">Municipal Agriculture Office</p>
                                <p className="text-green-100 text-xs mt-0.5">Livestock &amp; Regulatory Services Division</p>
                            </div>
                        </div>

                        <div className="flex gap-3 items-start p-3 bg-white/10 border border-white/20 rounded-lg">
                            <MapPin className="text-green-100 flex-shrink-0 mt-0.5" size={16} />
                            <div>
                                <p className="font-bold text-white uppercase tracking-tight text-[11px]">Office Location</p>
                                <p className="text-green-100 text-xs mt-0.5">Ground Floor, Municipal Hall, Sariaya, Quezon</p>
                            </div>
                        </div>

                        <div className="flex gap-3 items-start p-3 bg-white/10 border border-white/20 rounded-lg">
                            <Clock className="text-green-100 flex-shrink-0 mt-0.5" size={16} />
                            <div>
                                <p className="font-bold text-white uppercase tracking-tight text-[11px]">Service Hours</p>
                                <p className="text-green-100 text-xs mt-0.5">Monday to Friday, 8:00 AM to 5:00 PM</p>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="border-t border-white/20 pt-6 flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-green-100">
                    <span>Sariaya Municipal Agriculture Office</span>
                    <span className="text-green-200">Province of Quezon</span>
                </div>
            </div>

            {/* Right Side: Interactive Reset Card */}
            <main className="flex-1 flex flex-col justify-center items-center p-4 sm:p-6 md:p-12 overflow-y-auto bg-stone-50 md:bg-white">
                <div className="w-full max-w-md my-6 space-y-3">
                    <Link
                        to="/login"
                        className="inline-flex items-center gap-2 text-stone-500 hover-only:hover:text-green-700 text-xs font-black uppercase tracking-wider transition-colors duration-150 ease-smooth motion-reduce:transition-none w-fit"
                    >
                        <ArrowLeft size={14} strokeWidth={2.5} />
                        <span>Back to Sign In</span>
                    </Link>

                    <AnimatedEntrance className="w-full bg-white border border-stone-200 rounded-xl shadow-xs p-6 sm:p-8 md:p-10 space-y-6">
                        {/* Mobile Header Branding */}
                        <div className="flex md:hidden items-center justify-between pb-4 border-b border-stone-200">
                            <Link to="/" className="flex items-center gap-2.5">
                                <img
                                    src={AgriLogo}
                                    alt="Sariaya Agriculture Logo"
                                    className="w-8 h-8 rounded-full object-cover border border-stone-200"
                                />
                                <span className="font-black text-lg text-stone-800 tracking-tighter uppercase">
                                    Farm<span className="text-green-700">Pass</span>
                                </span>
                            </Link>
                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-600">
                                Sariaya Portal
                            </span>
                        </div>

                        {viewState === "success" && (
                            <div className="space-y-6 text-center py-2">
                                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-green-50 border border-green-200 text-green-700">
                                    <CheckCircle2 size={24} />
                                </div>
                                <div className="space-y-1.5">
                                    <h1 className="text-2xl font-black text-stone-800 uppercase tracking-tight">
                                        Password Updated
                                    </h1>
                                    <p className="text-stone-600 text-xs leading-relaxed">
                                        Your FarmPass password has been reset successfully. Use your new password to sign in to your account.
                                    </p>
                                </div>
                                <Link
                                    to="/login"
                                    replace
                                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 text-xs font-black uppercase tracking-widest text-white hover:bg-green-600 transition-colors duration-150 ease-smooth motion-reduce:transition-none"
                                >
                                    <span>Sign In Now</span>
                                </Link>
                            </div>
                        )}

                        {viewState === "expired" && (
                            <div className="space-y-5">
                                <div className="space-y-1">
                                    <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-amber-700 mb-2">
                                        <AlertCircle size={12} />
                                        <span>Link Expired or Invalid</span>
                                    </div>
                                    <h1 className="text-2xl font-black text-stone-800 uppercase tracking-tight">
                                        Request a New Link
                                    </h1>
                                    <p className="text-stone-600 text-xs leading-relaxed">
                                        {error || "This password reset link is invalid or has expired."} Enter your registered email address below and we&apos;ll send a fresh link.
                                    </p>
                                </div>

                                {recoveryError && (
                                    <div role="alert" className="bg-red-50 border-l-4 border-red-600 border border-stone-200 p-3.5 flex items-start gap-3 rounded-lg">
                                        <AlertCircle className="text-red-600 mt-0.5 flex-shrink-0" size={16} />
                                        <p className="text-xs text-stone-700 leading-relaxed">{recoveryError}</p>
                                    </div>
                                )}

                                {recoverySent ? (
                                    <div className="rounded-lg border border-green-200 bg-green-50 p-4 space-y-2">
                                        <div className="flex items-center gap-2 text-green-800 font-bold text-xs uppercase tracking-wide">
                                            <ShieldCheck size={16} />
                                            <span>Reset Email Sent</span>
                                        </div>
                                        <p className="text-xs text-stone-700 leading-relaxed">
                                            If an active account matches <span className="font-semibold text-stone-900">{recoveryEmail}</span>, a new password reset link is on its way.
                                        </p>
                                    </div>
                                ) : null}

                                <form onSubmit={handleRequestNewLink} className="space-y-4">
                                    <div>
                                        <label
                                            htmlFor="recovery-email"
                                            className="text-[10px] font-black uppercase tracking-widest text-stone-600"
                                        >
                                            Email Address
                                        </label>
                                        <div className="relative mt-1">
                                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                                            <input
                                                id="recovery-email"
                                                type="email"
                                                required
                                                autoComplete="email"
                                                placeholder="farmer@example.com"
                                                value={recoveryEmail}
                                                onChange={(event) => setRecoveryEmail(event.target.value)}
                                                className="h-10 w-full rounded-lg border border-stone-200 pl-9 pr-3 text-sm text-stone-800 outline-none focus:border-green-700 transition-colors"
                                            />
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={isSendingRecovery || recoveryCooldown > 0}
                                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 text-xs font-black uppercase tracking-widest text-white hover:bg-green-600 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-colors duration-150 ease-smooth motion-reduce:transition-none"
                                    >
                                        {isSendingRecovery ? (
                                            <>
                                                <RefreshCw size={14} className="animate-spin" />
                                                <span>Sending Link...</span>
                                            </>
                                        ) : recoveryCooldown > 0 ? (
                                            <span>Resend available in {recoveryCooldown}s</span>
                                        ) : (
                                            <span>Send New Reset Link</span>
                                        )}
                                    </button>
                                </form>
                            </div>
                        )}

                        {viewState === "form" && (
                            <>
                                <div className="space-y-1">
                                    <h1 className="text-2xl font-black text-stone-800 uppercase tracking-tight">
                                        Set New Password
                                    </h1>
                                    <p className="text-stone-600 text-xs font-normal">
                                        Create a strong password for your FarmPass account.
                                    </p>
                                </div>

                                {error && (
                                    <div role="alert" className="bg-red-50 border-l-4 border-red-600 border border-stone-200 p-3.5 flex items-start gap-3 rounded-lg">
                                        <AlertCircle className="text-red-600 mt-0.5 flex-shrink-0" size={16} />
                                        <div className="flex-1 text-xs">
                                            <p className="font-bold text-red-700 uppercase tracking-wide text-[11px] mb-0.5">Could Not Reset Password</p>
                                            <p className="text-stone-600 leading-relaxed">{error}</p>
                                        </div>
                                    </div>
                                )}

                                <form onSubmit={handleResetSubmit} className="space-y-4">
                                    {/* New Password */}
                                    <div>
                                        <label
                                            htmlFor="reset-new-password"
                                            className="text-[10px] font-black uppercase tracking-widest text-stone-600"
                                        >
                                            New Password
                                        </label>
                                        <div className="relative mt-1">
                                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                                            <input
                                                id="reset-new-password"
                                                type={showPassword ? "text" : "password"}
                                                required
                                                autoComplete="new-password"
                                                placeholder="Enter new password"
                                                value={password}
                                                onChange={(event) => setPassword(event.target.value)}
                                                className="h-10 w-full rounded-lg border border-stone-200 pl-9 pr-10 text-sm text-stone-800 outline-none focus:border-green-700 transition-colors"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword((value) => !value)}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-800 cursor-pointer"
                                                aria-label={showPassword ? "Hide new password" : "Show new password"}
                                            >
                                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                            </button>
                                        </div>

                                        {/* Live Password Checklist */}
                                        <ul className="mt-2.5 space-y-1 text-xs">
                                            <li className={`flex items-center gap-1.5 ${hasMinLength ? "text-green-700 font-semibold" : "text-stone-500"}`}>
                                                <Check size={13} className={hasMinLength ? "text-green-700" : "text-stone-300"} />
                                                <span>At least 8 characters</span>
                                            </li>
                                            <li className={`flex items-center gap-1.5 ${isNotNumericOnly ? "text-green-700 font-semibold" : "text-stone-500"}`}>
                                                <Check size={13} className={isNotNumericOnly ? "text-green-700" : "text-stone-300"} />
                                                <span>Not entirely numeric</span>
                                            </li>
                                        </ul>
                                    </div>

                                    {/* Confirm Password */}
                                    <div>
                                        <label
                                            htmlFor="reset-confirm-password"
                                            className="text-[10px] font-black uppercase tracking-widest text-stone-600"
                                        >
                                            Confirm Password
                                        </label>
                                        <div className="relative mt-1">
                                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                                            <input
                                                id="reset-confirm-password"
                                                type={showConfirmPassword ? "text" : "password"}
                                                required
                                                autoComplete="new-password"
                                                placeholder="Re-enter new password"
                                                value={confirmPassword}
                                                onChange={(event) => setConfirmPassword(event.target.value)}
                                                className={`h-10 w-full rounded-lg border pl-9 pr-10 text-sm text-stone-800 outline-none transition-colors ${
                                                    passwordsMismatch
                                                        ? "border-red-400 focus:border-red-600"
                                                        : passwordsMatch
                                                        ? "border-green-600 focus:border-green-700"
                                                        : "border-stone-200 focus:border-green-700"
                                                }`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowConfirmPassword((value) => !value)}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-800 cursor-pointer"
                                                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                                            >
                                                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                            </button>
                                        </div>

                                        {passwordsMatch && (
                                            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-green-700">
                                                <Check size={13} />
                                                <span>Passwords match</span>
                                            </p>
                                        )}
                                        {passwordsMismatch && (
                                            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-600">
                                                <AlertCircle size={13} />
                                                <span>Passwords do not match</span>
                                            </p>
                                        )}
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={!canSubmit}
                                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 text-xs font-black uppercase tracking-widest text-white hover:bg-green-600 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-colors duration-150 ease-smooth motion-reduce:transition-none"
                                    >
                                        {isSubmitting ? (
                                            <>
                                                <RefreshCw size={14} className="animate-spin" />
                                                <span>Saving Password...</span>
                                            </>
                                        ) : (
                                            <span>Reset Password</span>
                                        )}
                                    </button>
                                </form>
                            </>
                        )}
                    </AnimatedEntrance>
                </div>
            </main>
        </div>
    );
}
