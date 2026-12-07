import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import { CheckCircle2, AlertCircle, Clock, FileCheck2, ArrowRight } from 'lucide-react';
import AnimatedEntrance from '../../../components/motion/AnimatedEntrance';

const MAX_RETRIES = 10;
const POLL_INTERVAL = 3000;

// Page shown after a farmer completes a payment session.
// Displays a GCash-style receipt (Option C) upon successful verification.
const PaymentSuccess = () => {
    const [status, setStatus] = useState('verifying');
    const [paymentData, setPaymentData] = useState(null);
    const { issued_permit_id } = useParams();
    const navigate = useNavigate();

    const attemptsRef = useRef(0);
    const timeoutRef = useRef(null);

    useEffect(() => {
        if (!issued_permit_id) return;
        let cancelled = false;

        const verify = async () => {
            if (cancelled) return;
            if (!navigator.onLine) {
                timeoutRef.current = setTimeout(verify, POLL_INTERVAL);
                return;
            }
            try {
                const res = await api.post(`/payment/${issued_permit_id}/verify_session/`);
                if (cancelled) return;

                if (res.data.verified) {
                    clearTimeout(timeoutRef.current);
                    setStatus('success');
                    setPaymentData(res.data.data);
                } else {
                    attemptsRef.current++;
                    if (attemptsRef.current < MAX_RETRIES) {
                        timeoutRef.current = setTimeout(verify, POLL_INTERVAL);
                    } else {
                        setStatus('error');
                    }
                }
            } catch (err) {
                if (cancelled) return;
                console.error("Verification error:", err);
                if (!err.response) {
                    timeoutRef.current = setTimeout(verify, POLL_INTERVAL);
                    return;
                }
                attemptsRef.current++;
                if (attemptsRef.current < MAX_RETRIES) {
                    timeoutRef.current = setTimeout(verify, POLL_INTERVAL);
                } else {
                    setStatus('error');
                }
            }
        };

        verify();

        return () => {
            cancelled = true;
            clearTimeout(timeoutRef.current);
        };
    }, [issued_permit_id]);

    return (
        <div className="min-h-screen bg-stone-50/50 flex items-center justify-center p-3 sm:p-6">
            <div className={`max-w-md w-full bg-white border border-stone-200 rounded-xl ${status === 'success' ? 'p-0 shadow-xl' : 'p-6 sm:p-8 lg:p-12 shadow-xs'} space-y-6 sm:space-y-8 overflow-hidden transition-all duration-500`}>

                {status === 'verifying' && (
                    <div className="flex flex-col items-center text-center space-y-5 sm:space-y-6">
                        <div className="relative">
                            <Clock size={40} className="text-stone-200 animate-pulse sm:w-12 sm:h-12" />
                            <div className="absolute inset-0 flex items-center justify-center">
                                <span className="loading loading-spinner loading-md text-green-700"></span>
                            </div>
                        </div>
                        <div className="space-y-2">
                            <h2 className="text-sm font-black uppercase tracking-widest text-stone-800">
                                Verifying Payment
                            </h2>
                            <p className="text-xs text-stone-500 font-medium leading-relaxed">
                                We are confirming your transaction with the payment gateway. This usually takes a few moments.
                            </p>
                        </div>
                    </div>
                )}

                {status === 'success' && (
                    <AnimatedEntrance className="flex flex-col">
                        {/* Receipt Header */}
                        <div className="bg-green-700 p-5 sm:p-8 text-center space-y-3 sm:space-y-4">
                            <div className="inline-flex p-2.5 sm:p-3 bg-white/20 backdrop-blur-sm rounded-full text-white ring-4 ring-white/10">
                                <CheckCircle2 size={26} className="sm:w-8 sm:h-8" />
                            </div>
                            <div className="space-y-1">
                                <h1 className="text-lg sm:text-xl font-black text-white uppercase tracking-widest">
                                    Payment Successful
                                </h1>
                                <p className="text-[10px] font-black uppercase tracking-[0.3em] text-green-100/70">
                                    FarmPass Secure Transaction
                                </p>
                            </div>
                        </div>

                        {/* Amount Section */}
                        <div className="p-5 sm:p-8 text-center border-b border-stone-100 space-y-1 bg-white">
                            <p className="text-[10px] font-black uppercase tracking-widest text-stone-500">Total Amount Paid</p>
                            <div className="text-3xl sm:text-4xl font-black text-stone-800 tracking-tighter">
                                <span className="text-xl sm:text-2xl mr-1 font-sans">₱</span>{paymentData?.amount?.toLocaleString() || '0.00'}
                            </div>
                        </div>

                        {/* Transaction Details */}
                        <div className="p-5 sm:p-8 space-y-5 sm:space-y-6 bg-stone-50/30">
                            <div className="space-y-3 sm:space-y-4">
                                <div className="flex justify-between items-start">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">Recipient</span>
                                    <span className="text-[11px] font-black text-stone-800 uppercase text-right">Sariaya Municipal<br />Agriculture Office</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">Date & Time</span>
                                    <span className="text-[11px] font-black text-stone-800 uppercase">
                                        {paymentData?.created_at ? new Date(paymentData.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }) : 'N/A'}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center pt-4 border-t border-stone-100">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">Reference No.</span>
                                    <span className="text-[11px] font-mono font-black text-stone-800 uppercase">
                                        {paymentData?.gateway_request_id || paymentData?.gateway_session_id || 'N/A'}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">Payment Method</span>
                                    <span className="text-[11px] font-black text-stone-800 uppercase">{paymentData?.method || 'ONLINE'}</span>
                                </div>
                            </div>

                            <div className="pt-6 space-y-2">
                                <button
                                    type="button"
                                    onClick={() => navigate(`/farmer/application/download/${issued_permit_id}`)}
                                    className="w-full bg-green-700 hover:bg-green-600 text-white py-4 rounded-lg shadow-xs text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2 group cursor-pointer"
                                >
                                    Get Permit Documents <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate('/farmer/application')}
                                    className="w-full bg-white hover:bg-stone-100 text-stone-700 border border-stone-300 py-3 rounded-lg text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer"
                                >
                                    Back to My Applications
                                </button>
                            </div>

                            <div className="flex flex-col items-center gap-2 pt-2">
                                <p className="text-[9px] font-medium text-stone-500 text-center uppercase tracking-wider">
                                    Your permit is being generated and will be available in your dashboard shortly.
                                </p>
                            </div>
                        </div>

                        {/* Footer Logo */}
                        <div className="p-6 border-t border-stone-100 bg-white flex items-center justify-center gap-2">
                            <FileCheck2 size={16} className="text-stone-500" />
                            <span className="text-[10px] font-black text-stone-500 uppercase tracking-[0.3em]">FarmPass</span>
                        </div>
                    </AnimatedEntrance>
                )}

                {status === 'error' && (
                    <div className="flex flex-col items-center text-center space-y-6">
                        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-600">
                            <AlertCircle size={40} />
                        </div>
                        <div className="space-y-2">
                            <h2 className="text-xl font-black text-stone-800 uppercase tracking-tighter">
                                Verification Timeout
                            </h2>
                            <p className="text-xs text-red-700 font-medium leading-relaxed pt-2">
                                Payment confirmation is taking longer than expected. If your account was debited, your permit will update automatically once the payment gateway synchronizes.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="w-full border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 py-4 rounded-lg shadow-xs text-xs font-black uppercase tracking-widest transition-colors cursor-pointer"
                        >
                            Try Verifying Again
                        </button>
                        <Link
                            to="/farmer/"
                            className="text-[10px] font-black uppercase tracking-widest text-stone-600 hover:text-stone-900 transition-colors"
                        >
                            Return to Dashboard
                        </Link>
                    </div>
                )}

                {status !== 'success' && (
                    <div className="pt-4 border-t border-stone-100 flex items-center justify-center gap-2">
                        <FileCheck2 size={14} className="text-stone-500" />
                        <span className="text-[9px] font-black text-stone-500 uppercase tracking-[0.2em]">FarmPass Secure Payment</span>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PaymentSuccess;
