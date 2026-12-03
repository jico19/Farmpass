import LoadingLayout from '../../../components/ui/LoadingLayout';
import { useParams, Link } from "react-router-dom"
import { useGetPermit } from '../../../hooks/useApplications'
import {
    FileText,
    AlertCircle,
    ArrowLeft,
    FileBadge,
    FileCheck2,
    ShieldCheck,
    Loader2
} from "lucide-react"
import DownloadCard from "./DownloadCard"
import { documentAccessNotice } from '../../../lib/documentAccess';
import { getErrorMessage } from '../../../lib/utils';

// Page for downloading issued permits and related health documents.
// Only accessible after the permit has been released and paid for.
const DownloadApplication = () => {
    const { id } = useParams()
    const { data: docs, isLoading, isError, error, refetch } = useGetPermit(id)
    const notice = documentAccessNotice(error);

    const hasAnyDocs = Boolean(
        docs?.issued_permit_pdf ||
        docs?.animal_inspection_certificate ||
        docs?.mao_certificate ||
        docs?.veterinary_health_certificate ||
        docs?.transportation_pass
    );

    if (isError) {
        return (
            <div className="max-w-3xl mx-auto p-8 mt-12">
                <div className="bg-red-50 border border-red-200 p-8 flex flex-col items-center text-center gap-4 rounded-xl shadow-xs">
                    <AlertCircle size={32} className="text-red-600" />
                    <div>
                        <h2 className="font-black uppercase text-sm tracking-widest text-red-700 mb-2">{notice?.title || 'Could not load documents'}</h2>
                        <p role="alert" className="text-sm text-red-700 font-medium max-w-sm">
                            {notice?.message || getErrorMessage(error, 'Could not load your documents. Please try again.')}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
                        <button
                            type="button"
                            onClick={() => refetch()}
                            className="px-5 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-black uppercase tracking-widest rounded-lg transition-colors cursor-pointer"
                        >
                            Try Again
                        </button>
                        <Link 
                            to="/farmer/application" 
                            className="px-5 py-2 border border-red-200 bg-white text-red-700 text-xs font-black uppercase tracking-widest hover:bg-red-50 rounded-lg transition-colors"
                        >
                            Back to My Applications
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <LoadingLayout loading={isLoading}>
        <div className="min-h-screen bg-stone-50/50 p-6 lg:p-12">
            <div className="max-w-4xl mx-auto space-y-12">
                
                {/* Navigation and Title */}
                <div className="space-y-6">
                    <Link 
                        to="/farmer/application" 
                        className="inline-flex items-center gap-2 text-stone-600 hover:text-stone-900 font-black text-[10px] uppercase tracking-widest transition-colors"
                    >
                        <ArrowLeft size={14} /> Back to My Applications
                    </Link>

                    <div className="flex flex-col gap-4">
                        <div className="flex items-center gap-3">
                            <span className="px-2 py-0.5 bg-green-50 text-green-700 border border-green-600 rounded-md text-[10px] font-black uppercase tracking-widest">
                                Released
                            </span>
                            <span className="text-stone-500 font-mono text-[10px] font-black uppercase tracking-widest">
                                ID: {id}
                            </span>
                        </div>
                        <h1 className="text-3xl font-black text-stone-800 uppercase tracking-tighter leading-none">
                            Get Your Permits
                        </h1>
                        <p className="text-stone-600 text-sm font-medium max-w-xl">
                            Your official transport documents are ready. Please download and keep these files with you during livestock movement.
                        </p>
                    </div>
                </div>

                {/* Document List Section */}
                <div className="space-y-8">
                    <div className="flex items-center gap-3">
                        <FileCheck2 size={20} className="text-stone-500" />
                        <h2 className="text-[10px] font-black uppercase tracking-widest text-stone-600">
                            Available Documents
                        </h2>
                        <div className="flex-1 border-t border-stone-200"></div>
                    </div>

                    {docs?.is_generating && (
                        <div role="status" className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-xs text-amber-800 font-medium">
                            <Loader2 size={16} className="animate-spin shrink-0 text-amber-700" />
                            <span>Some official PDFs are still being finalized. This page will update automatically as soon as each document is ready.</span>
                        </div>
                    )}

                    {!isLoading && !hasAnyDocs && !docs?.is_generating && (
                        <div className="bg-white border border-stone-200 rounded-xl p-8 text-center space-y-2 shadow-xs">
                            <FileText size={28} className="text-stone-400 mx-auto" />
                            <p className="text-xs font-black uppercase tracking-widest text-stone-800">No downloadable files available yet</p>
                            <p className="text-xs text-stone-500">Your permit documents are still being processed. Please check back in a moment.</p>
                        </div>
                    )}

                    <div className="grid gap-4">
                        {/* Primary Permit */}
                        <DownloadCard
                            title="Official Transport Permit"
                            description="The main permit for moving swine. This file contains your secure QR code."
                            url={docs?.issued_permit_pdf}
                            fileName={`Permit_${id}.pdf`}
                            icon={FileBadge}
                            isPrimary={true}
                            isGenerating={Boolean(docs?.generating?.includes('issued_permit_pdf'))}
                        />

                        {/* AIC */}
                        <DownloadCard
                            title="Animal Inspection Certificate (AIC)"
                            description="Official health inspection clearance issued by the Municipal Agriculturist."
                            url={docs?.animal_inspection_certificate}
                            fileName={`AIC_${id}.pdf`}
                            icon={FileCheck2}
                            isGenerating={Boolean(docs?.generating?.includes('animal_inspection_certificate'))}
                        />

                        {/* MAO Certificate */}
                        <DownloadCard
                            title="MAO Health & ASF-Free Certification"
                            description="Official certification of no swine disease and ASF-free status issued by the Municipal Agriculturist."
                            url={docs?.mao_certificate}
                            fileName={`MAO_Certificate_${id}.pdf`}
                            icon={ShieldCheck}
                            isGenerating={Boolean(docs?.generating?.includes('mao_certificate'))}
                        />

                        {/* VHC */}
                        <DownloadCard
                            title="Health Certificate"
                            description="Animal health clearance issued by the Provincial Veterinarian (OPV)."
                            url={docs?.veterinary_health_certificate}
                            fileName={`VHC_${id}.png`}
                            icon={FileText}
                        />

                        {/* Transportation Pass */}
                        <DownloadCard
                            title="Transport Pass"
                            description="Required document for crossing provincial boundaries."
                            url={docs?.transportation_pass}
                            fileName={`TransportPass_${id}.png`}
                            icon={FileText}
                        />
                    </div>
                </div>

                {/* Information Notice */}
                <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-6 flex gap-4">
                    <AlertCircle size={20} className="text-stone-500 shrink-0" />
                    <p className="text-xs text-stone-600 font-medium leading-relaxed">
                        <span className="font-black text-stone-800 uppercase block mb-1">Important Note</span>
                        Inspectors will scan the QR code on your Transport Permit. Ensure the digital or printed copy is clear and readable at all times during transit.
                    </p>
                </div>
            </div>
        </div>
        </LoadingLayout>
    );
};

export default DownloadApplication;
