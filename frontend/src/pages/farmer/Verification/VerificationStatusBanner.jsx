import Skeleton from 'react-loading-skeleton';
import {
    CheckCircle2,
    Clock,
    AlertCircle,
    AlertTriangle,
    Check,
} from 'lucide-react';
import { VERIFICATION_STEPS, getVerificationStepIndex } from './verificationConfig';

const BANNER_CONFIG = {
    VERIFIED: {
        container: 'bg-green-50/70 border-green-600/30',
        iconBg: 'bg-green-100 text-green-700',
        Icon: CheckCircle2,
        badge: 'bg-green-100 text-green-800 border-green-600/30',
        badgeText: 'Active',
        title: 'Account Verified',
        titleColor: 'text-green-900',
        bodyColor: 'text-green-800/90',
        description:
            'Your standing credentials are approved by the Municipal Agriculture Office and attach automatically to your livestock permit requests.',
    },
    MISMATCH: {
        container: 'bg-amber-50/80 border-amber-500/40',
        iconBg: 'bg-amber-100 text-amber-700',
        Icon: AlertTriangle,
        badge: 'bg-amber-100 text-amber-800 border-amber-500/30',
        badgeText: 'Renewal Needed',
        title: 'Verification Records Incomplete',
        titleColor: 'text-amber-900',
        bodyColor: 'text-amber-800',
        description:
            'One or more standing credentials are missing, expired, or not yet verified. Update the flagged document below to restore permit access.',
    },
    PENDING_REVIEW: {
        container: 'bg-amber-50/70 border-amber-500/35',
        iconBg: 'bg-amber-100 text-amber-700',
        Icon: Clock,
        badge: 'bg-amber-100 text-amber-800 border-amber-500/30',
        badgeText: 'Waiting for Review',
        title: 'Documents Being Checked',
        titleColor: 'text-amber-900',
        bodyColor: 'text-amber-800',
        description:
            'MAO staff are reviewing your uploaded credentials. You will receive an SMS notification once approved so you can apply for permits.',
    },
    REJECTED: {
        container: 'bg-red-50/80 border-red-500/40',
        iconBg: 'bg-red-100 text-red-700',
        Icon: AlertCircle,
        badge: 'bg-red-100 text-red-800 border-red-500/30',
        badgeText: 'Not Approved',
        title: 'Documents Need Attention',
        titleColor: 'text-red-900',
        bodyColor: 'text-red-800',
        description:
            'Please upload a clear, valid copy of the flagged document below and send it again for review.',
    },
    UNVERIFIED: {
        container: 'bg-stone-100/80 border-stone-200',
        iconBg: 'bg-white text-stone-700 border border-stone-200',
        Icon: AlertTriangle,
        badge: 'bg-white text-stone-700 border-stone-200',
        badgeText: 'Action Required',
        title: 'Upload Required Credentials',
        titleColor: 'text-stone-800',
        bodyColor: 'text-stone-600',
        description:
            "Upload both your Handler's License and Transport License once. After MAO approves them, you won't need to re-upload them for each permit request.",
    },
};

const VerificationStatusBanner = ({
    status,
    storedStatus,
    remarks,
    verifiedCount,
    uploadedCount,
    totalRequired,
    loading,
}) => {
    if (loading) {
        return (
            <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                    <Skeleton width={40} height={40} borderRadius={8} />
                    <div className="flex-1 space-y-2">
                        <Skeleton width="40%" height={18} />
                        <Skeleton width="85%" height={14} />
                    </div>
                </div>
                <div className="pt-3 border-t border-stone-100">
                    <Skeleton height={28} borderRadius={8} />
                </div>
            </div>
        );
    }

    const isMismatch = storedStatus === 'VERIFIED' && status !== 'VERIFIED';
    const bannerKey = isMismatch ? 'MISMATCH' : status || 'UNVERIFIED';
    const cfg = BANNER_CONFIG[bannerKey] || BANNER_CONFIG.UNVERIFIED;
    const StatusIcon = cfg.Icon;

    const currentStep = getVerificationStepIndex(status);
    const readinessText =
        status === 'VERIFIED'
            ? `${verifiedCount} of ${totalRequired} verified`
            : `${uploadedCount} of ${totalRequired} on file`;

    return (
        <section
            aria-label="Account verification status"
            className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden"
        >
            {/* Status Message Row */}
            <div className={`p-4 sm:p-5 border-b ${cfg.container}`}>
                <div className="flex items-start gap-3 sm:gap-3.5">
                    <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${cfg.iconBg}`}
                    >
                        <StatusIcon size={20} aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className={`text-sm sm:text-base font-black tracking-tight ${cfg.titleColor}`}>
                                {cfg.title}
                            </h2>
                            <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-widest ${cfg.badge}`}
                            >
                                {cfg.badgeText}
                            </span>
                        </div>
                        <p className={`text-xs sm:text-sm leading-relaxed ${cfg.bodyColor}`}>
                            {cfg.description}
                        </p>

                        {status === 'REJECTED' && (
                            <div className="mt-2.5 bg-white border border-red-200 rounded-lg px-3.5 py-2.5 text-xs sm:text-sm text-red-900">
                                <span className="text-[10px] font-black uppercase tracking-widest text-red-600 block mb-0.5">
                                    Remarks from MAO
                                </span>
                                <span className="font-medium">
                                    {remarks || 'One or more uploaded documents were unclear or invalid.'}
                                </span>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* 3-Step Verification Progress Bar */}
            <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <ol
                    aria-label="Verification steps"
                    className="flex items-center flex-1 min-w-0 gap-1.5 sm:gap-2"
                >
                    {VERIFICATION_STEPS.map((step, idx) => {
                        const isCompleted =
                            idx < currentStep || (idx === 2 && status === 'VERIFIED');
                        const isCurrent = idx === currentStep && !isCompleted;

                        return (
                            <li
                                key={step.key}
                                className={`flex items-center min-w-0 ${
                                    idx < VERIFICATION_STEPS.length - 1 ? 'flex-1' : 'shrink-0'
                                }`}
                            >
                                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                                    <span
                                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 transition-colors ${
                                            isCompleted
                                                ? 'bg-green-700 text-white'
                                                : isCurrent
                                                ? 'bg-green-50 text-green-700 border-2 border-green-700'
                                                : 'bg-stone-100 text-stone-400 border border-stone-200'
                                        }`}
                                    >
                                        {isCompleted ? <Check size={13} strokeWidth={3} /> : idx + 1}
                                    </span>
                                    <span
                                        className={`text-xs truncate ${
                                            isCompleted || isCurrent
                                                ? 'font-bold text-stone-800'
                                                : 'font-medium text-stone-400'
                                        }`}
                                    >
                                        <span className="sm:hidden">{step.shortLabel}</span>
                                        <span className="hidden sm:inline">{step.label}</span>
                                    </span>
                                </div>
                                {idx < VERIFICATION_STEPS.length - 1 && (
                                    <div
                                        aria-hidden="true"
                                        className={`h-0.5 flex-1 mx-2 rounded-full ${
                                            idx < currentStep ? 'bg-green-700' : 'bg-stone-200'
                                        }`}
                                    />
                                )}
                            </li>
                        );
                    })}
                </ol>

                <span className="inline-flex items-center self-start sm:self-center shrink-0 px-2.5 py-1 rounded-md bg-stone-100 text-stone-700 text-[10px] font-black uppercase tracking-widest">
                    {readinessText}
                </span>
            </div>
        </section>
    );
};

export default VerificationStatusBanner;
